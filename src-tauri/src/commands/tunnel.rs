use crate::error::{AppError, Result};
use crate::events::{emit, Emitter};
use crate::platform;
use crate::state::AppState;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::State;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::sync::mpsc;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const TUNNEL_START_TIMEOUT: Duration = Duration::from_secs(20);
const REACHABILITY_TIMEOUT: Duration = Duration::from_secs(6);

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum TunnelProvider {
    #[default]
    Cloudflare,
    Ssh,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TunnelInfo {
    pub project_id: String,
    pub port: u16,
    pub url: String,
    pub pid: u32,
    pub provider: TunnelProvider,
    pub reachable: Option<bool>,
    pub reachability_error: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct TunnelStatusEvent {
    project_id: String,
    tunnel: Option<TunnelInfo>,
}

struct TunnelEntry {
    gen: u64,
    port: u16,
    url: String,
    pid: u32,
    provider: TunnelProvider,
    reachable: Option<bool>,
    reachability_error: Option<String>,
}

impl TunnelEntry {
    fn to_info(&self, project_id: &str) -> TunnelInfo {
        TunnelInfo {
            project_id: project_id.to_string(),
            port: self.port,
            url: self.url.clone(),
            pid: self.pid,
            provider: self.provider,
            reachable: self.reachable,
            reachability_error: self.reachability_error.clone(),
        }
    }
}

pub struct TunnelManager {
    emitter: Emitter,
    entries: Mutex<HashMap<String, TunnelEntry>>,
    gen: AtomicU64,
}

impl TunnelManager {
    pub fn new(emitter: Emitter) -> Arc<Self> {
        Arc::new(Self {
            emitter,
            entries: Mutex::new(HashMap::new()),
            gen: AtomicU64::new(0),
        })
    }

    pub fn get(&self, project_id: &str) -> Option<TunnelInfo> {
        self.entries
            .lock()
            .unwrap()
            .get(project_id)
            .map(|e| e.to_info(project_id))
    }

    fn emit_status(&self, project_id: &str, tunnel: Option<TunnelInfo>) {
        emit(
            &self.emitter,
            "tunnel://status",
            &TunnelStatusEvent {
                project_id: project_id.to_string(),
                tunnel,
            },
        );
    }

    pub async fn start(
        self: &Arc<Self>,
        project_id: String,
        port: u16,
        provider: TunnelProvider,
    ) -> Result<TunnelInfo> {
        // Reuse existing active tunnel if it already targets the same port and provider.
        if let Some(existing) = self.get(&project_id) {
            if existing.port == port && existing.provider == provider {
                return Ok(existing);
            }
            self.stop(&project_id).await?;
        }

        let (mut cmd, provider_label) = match provider {
            TunnelProvider::Cloudflare => {
                let bin = find_cloudflared().ok_or_else(|| {
                    AppError::msg(
                        "cloudflared is not installed (install with: winget install Cloudflare.cloudflared)",
                    )
                })?;
                let target_url = format!("http://127.0.0.1:{port}");
                let mut cmd = tokio::process::Command::new(&bin);
                cmd.args(["tunnel", "--no-autoupdate", "--url", &target_url]);
                (cmd, "cloudflared")
            }
            TunnelProvider::Ssh => {
                let bin = find_ssh().ok_or_else(|| {
                    AppError::msg("ssh client is not installed (OpenSSH Client is built into Windows 10/11)")
                })?;
                let forward = format!("80:127.0.0.1:{port}");
                let mut cmd = tokio::process::Command::new(&bin);
                cmd.args([
                    "-o",
                    "StrictHostKeyChecking=accept-new",
                    "-o",
                    "BatchMode=yes",
                    "-o",
                    "ForwardAgent=no",
                    "-o",
                    "ServerAliveInterval=30",
                    "-o",
                    "ExitOnForwardFailure=yes",
                    "-o",
                    "ConnectTimeout=15",
                    "-R",
                    &forward,
                    "nokey@localhost.run",
                ]);
                (cmd, "ssh")
            }
        };

        cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::msg(format!("Failed to start {provider_label}: {e}")))?;
        let pid = child
            .id()
            .ok_or_else(|| AppError::msg(format!("{provider_label} exited immediately")))?;
        platform::bind_to_app_lifetime(pid);

        let (url_tx, mut url_rx) = mpsc::unbounded_channel::<String>();
        let last_err = Arc::new(Mutex::new(String::new()));

        if let Some(stdout) = child.stdout.take() {
            spawn_reader(stdout, provider, url_tx.clone(), last_err.clone());
        }
        if let Some(stderr) = child.stderr.take() {
            spawn_reader(stderr, provider, url_tx, last_err.clone());
        }

        let url = tokio::select! {
            found = url_rx.recv() => {
                match found {
                    Some(u) => u,
                    None => {
                        let _ = tauri::async_runtime::spawn_blocking(move || platform::kill_tree(pid)).await;
                        let detail = last_err.lock().unwrap().clone();
                        return Err(AppError::msg(if detail.is_empty() {
                            format!("{provider_label} closed before providing a tunnel URL")
                        } else {
                            format!("{provider_label} exited: {detail}")
                        }));
                    }
                }
            }
            status = child.wait() => {
                let detail = last_err.lock().unwrap().clone();
                let code = status.ok().and_then(|s| s.code());
                return Err(AppError::msg(if !detail.is_empty() {
                    format!("{provider_label} exited: {detail}")
                } else {
                    format!(
                        "{provider_label} exited early (code {})",
                        code.map(|c| c.to_string()).unwrap_or_else(|| "?".into())
                    )
                }));
            }
            _ = tokio::time::sleep(TUNNEL_START_TIMEOUT) => {
                let _ = tauri::async_runtime::spawn_blocking(move || platform::kill_tree(pid)).await;
                return Err(AppError::msg(match provider {
                    TunnelProvider::Cloudflare => "Timed out waiting for Cloudflare tunnel URL",
                    TunnelProvider::Ssh => "Timed out waiting for SSH (localhost.run) tunnel URL",
                }));
            }
        };

        let gen = self.gen.fetch_add(1, Ordering::SeqCst) + 1;
        let initial_info = TunnelInfo {
            project_id: project_id.clone(),
            port,
            url: url.clone(),
            pid,
            provider,
            reachable: None,
            reachability_error: None,
        };

        // If another concurrent start raced us for the same project, kill the superseded one.
        let replaced_pid = {
            let mut g = self.entries.lock().unwrap();
            g.insert(
                project_id.clone(),
                TunnelEntry {
                    gen,
                    port,
                    url: url.clone(),
                    pid,
                    provider,
                    reachable: None,
                    reachability_error: None,
                },
            )
            .map(|old| old.pid)
        };
        if let Some(old_pid) = replaced_pid {
            let _ = tauri::async_runtime::spawn_blocking(move || platform::kill_tree(old_pid)).await;
        }

        self.emit_status(&project_id, Some(initial_info.clone()));

        let me = self.clone();
        let watch_id = project_id.clone();
        tauri::async_runtime::spawn(async move {
            let _ = child.wait().await;
            me.on_exit(&watch_id, gen);
        });

        // Actively probe the public tunnel URL from the current network so blocked providers
        // (e.g. Cloudflare in restricted networks) surface a clear warning immediately.
        let (reachable, reach_err) = check_url_reachable(&url).await;
        let final_info = {
            let mut g = self.entries.lock().unwrap();
            if let Some(entry) = g.get_mut(&project_id).filter(|e| e.gen == gen) {
                entry.reachable = Some(reachable);
                entry.reachability_error = reach_err;
                Some(entry.to_info(&project_id))
            } else {
                None
            }
        };

        if let Some(info) = final_info {
            self.emit_status(&project_id, Some(info.clone()));
            Ok(info)
        } else {
            Ok(initial_info)
        }
    }

    pub async fn recheck(&self, project_id: &str) -> Result<Option<TunnelInfo>> {
        let target = {
            let mut g = self.entries.lock().unwrap();
            if let Some(entry) = g.get_mut(project_id) {
                entry.reachable = None;
                entry.reachability_error = None;
                let info = entry.to_info(project_id);
                Some((entry.gen, entry.url.clone(), info))
            } else {
                None
            }
        };
        let Some((gen, url, checking_info)) = target else {
            return Ok(None);
        };
        self.emit_status(project_id, Some(checking_info));

        let (reachable, reach_err) = check_url_reachable(&url).await;
        let updated = {
            let mut g = self.entries.lock().unwrap();
            if let Some(entry) = g.get_mut(project_id).filter(|e| e.gen == gen) {
                entry.reachable = Some(reachable);
                entry.reachability_error = reach_err;
                Some(entry.to_info(project_id))
            } else {
                None
            }
        };
        if let Some(ref info) = updated {
            self.emit_status(project_id, Some(info.clone()));
        }
        Ok(updated)
    }

    fn on_exit(&self, project_id: &str, gen: u64) {
        let removed = {
            let mut g = self.entries.lock().unwrap();
            if g.get(project_id).map(|e| e.gen) == Some(gen) {
                g.remove(project_id).is_some()
            } else {
                false
            }
        };
        if removed {
            self.emit_status(project_id, None);
        }
    }

    pub async fn stop(&self, project_id: &str) -> Result<()> {
        let removed = self.entries.lock().unwrap().remove(project_id);
        if let Some(entry) = removed {
            let pid = entry.pid;
            let _ = tauri::async_runtime::spawn_blocking(move || platform::kill_tree(pid)).await;
            self.emit_status(project_id, None);
        }
        Ok(())
    }

    pub fn stop_all_blocking(&self) {
        let drained: Vec<(String, TunnelEntry)> = self.entries.lock().unwrap().drain().collect();
        for (project_id, entry) in drained {
            let _ = platform::kill_tree(entry.pid);
            self.emit_status(&project_id, None);
        }
    }
}

fn reachability_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(REACHABILITY_TIMEOUT)
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()
            .expect("tunnel reachability http client")
    })
}

pub async fn check_url_reachable(url: &str) -> (bool, Option<String>) {
    check_url_reachable_with_timeout(url, REACHABILITY_TIMEOUT).await
}

pub async fn check_url_reachable_with_timeout(url: &str, timeout: Duration) -> (bool, Option<String>) {
    let deadline = Instant::now() + timeout;
    let client = reachability_client();
    let mut last_error = String::new();

    for attempt in 0..2 {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining < Duration::from_millis(150) {
            break;
        }

        match client.get(url).timeout(remaining).send().await {
            Ok(resp) => {
                let code = resp.status().as_u16();
                if (200..300).contains(&code) {
                    return (true, None);
                }
                last_error = format!("HTTP {code} (application did not return 2xx)");
            }
            Err(err) => {
                last_error = if err.is_timeout() {
                    format!("Timed out after {} s", timeout.as_secs().max(1))
                } else if err.is_connect() {
                    "Connection failed or blocked by network".into()
                } else {
                    err.to_string()
                };
            }
        }

        // Fresh tunnel subdomains (especially trycloudflare.com) can need a brief DNS propagation window.
        if attempt == 0 {
            let remaining_after = deadline.saturating_duration_since(Instant::now());
            if remaining_after > Duration::from_millis(1200) {
                tokio::time::sleep(Duration::from_millis(700)).await;
            } else {
                break;
            }
        }
    }

    if last_error.is_empty() {
        last_error = format!("Timed out after {} s", timeout.as_secs().max(1));
    }
    (false, Some(last_error))
}

fn spawn_reader<R: AsyncRead + Unpin + Send + 'static>(
    r: R,
    provider: TunnelProvider,
    url_tx: mpsc::UnboundedSender<String>,
    last_err: Arc<Mutex<String>>,
) {
    tauri::async_runtime::spawn(async move {
        let mut rd = BufReader::new(r);
        let mut buf = Vec::new();
        let mut sent = false;
        loop {
            buf.clear();
            match rd.read_until(b'\n', &mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let line = String::from_utf8_lossy(&buf).trim_end_matches(['\r', '\n']).to_string();
                    if !sent {
                        if let Some(url) = extract_tunnel_url(provider, &line) {
                            let _ = url_tx.send(url);
                            sent = true;
                        } else {
                            let cleaned = strip_ansi(&line);
                            let trimmed = cleaned.trim();
                            if !trimmed.is_empty() {
                                *last_err.lock().unwrap() = trimmed.to_string();
                            }
                        }
                    }
                }
            }
        }
    });
}

fn strip_ansi(line: &str) -> String {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"\x1b\[[0-9;?]*[a-zA-Z]").expect("valid ansi regex"));
    re.replace_all(line, "").into_owned()
}

pub fn extract_tunnel_url(provider: TunnelProvider, line: &str) -> Option<String> {
    match provider {
        TunnelProvider::Cloudflare => extract_trycloudflare_url(line),
        TunnelProvider::Ssh => extract_lhr_url(line),
    }
}

/// Extract a `https://<slug>.trycloudflare.com` URL from a cloudflared log line.
pub fn extract_trycloudflare_url(line: &str) -> Option<String> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com").expect("valid regex"));
    re.find(line).map(|m| m.as_str().to_string())
}

/// Extract a `https://<slug>.lhr.life` URL from localhost.run SSH output.
pub fn extract_lhr_url(line: &str) -> Option<String> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE
        .get_or_init(|| Regex::new(r"https://[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.lhr\.life").expect("valid regex"));
    re.find(line).map(|m| m.as_str().to_string())
}

/// Locate the `cloudflared` binary in PATH or standard installation folders.
pub fn find_cloudflared() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) {
        &["cloudflared.exe", "cloudflared"]
    } else {
        &["cloudflared"]
    };

    if let Some(path_env) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_env) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    #[cfg(windows)]
    {
        let pf = std::env::var("ProgramFiles").unwrap_or_default();
        let pf86 = std::env::var("ProgramFiles(x86)").unwrap_or_default();
        let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
        let profile = std::env::var("USERPROFILE").unwrap_or_default();
        let fallbacks = [
            format!(r"{pf}\cloudflared\cloudflared.exe"),
            format!(r"{pf86}\cloudflared\cloudflared.exe"),
            format!(r"{local}\Microsoft\WinGet\Links\cloudflared.exe"),
            format!(r"{local}\cloudflared\cloudflared.exe"),
            format!(r"{profile}\scoop\shims\cloudflared.exe"),
        ];
        for p in fallbacks {
            let path = PathBuf::from(p);
            if path.is_file() {
                return Some(path);
            }
        }
    }

    #[cfg(not(windows))]
    {
        for p in [
            "/opt/homebrew/bin/cloudflared",
            "/usr/local/bin/cloudflared",
            "/usr/bin/cloudflared",
        ] {
            let path = PathBuf::from(p);
            if path.is_file() {
                return Some(path);
            }
        }
    }

    None
}

/// Locate the system OpenSSH client binary (`ssh.exe` on Windows, `ssh` on Unix).
pub fn find_ssh() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) { &["ssh.exe", "ssh"] } else { &["ssh"] };

    if let Some(path_env) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_env) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    #[cfg(windows)]
    {
        let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
        let pf = std::env::var("ProgramFiles").unwrap_or_default();
        let fallbacks = [
            format!(r"{sys_root}\System32\OpenSSH\ssh.exe"),
            format!(r"{pf}\Git\usr\bin\ssh.exe"),
        ];
        for p in fallbacks {
            let path = PathBuf::from(p);
            if path.is_file() {
                return Some(path);
            }
        }
    }

    #[cfg(not(windows))]
    {
        for p in ["/usr/bin/ssh", "/usr/local/bin/ssh"] {
            let path = PathBuf::from(p);
            if path.is_file() {
                return Some(path);
            }
        }
    }

    None
}

#[tauri::command]
pub fn check_cloudflared() -> bool {
    find_cloudflared().is_some()
}

#[tauri::command]
pub fn check_ssh() -> bool {
    find_ssh().is_some()
}

#[tauri::command]
pub fn get_tunnel(state: State<'_, AppState>, project_id: String) -> Option<TunnelInfo> {
    state.tunnels.get(&project_id)
}

#[tauri::command]
pub async fn start_tunnel(
    state: State<'_, AppState>,
    project_id: String,
    provider: Option<TunnelProvider>,
) -> Result<TunnelInfo> {
    let project = state.store.get(&project_id)?;
    if state.runtime.managed_ports().get(&project.port) != Some(&project_id) {
        return Err(AppError::msg("Only a running PortDock project can be shared"));
    }
    state
        .tunnels
        .start(project.id, project.port, provider.unwrap_or_default())
        .await
}

#[tauri::command]
pub async fn recheck_tunnel(state: State<'_, AppState>, project_id: String) -> Result<Option<TunnelInfo>> {
    state.tunnels.recheck(&project_id).await
}

#[tauri::command]
pub async fn stop_tunnel(state: State<'_, AppState>, project_id: String) -> Result<()> {
    state.tunnels.stop(&project_id).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn parses_trycloudflare_url_from_banner() {
        let line = "2026-12-05T18:00:00Z INF |  https://solar-breeze-42a1.trycloudflare.com  |";
        assert_eq!(
            extract_trycloudflare_url(line).as_deref(),
            Some("https://solar-breeze-42a1.trycloudflare.com")
        );
    }

    #[test]
    fn ignores_non_trycloudflare_urls() {
        assert_eq!(extract_trycloudflare_url("INF Visit https://cloudflare.com/docs"), None);
        assert_eq!(extract_trycloudflare_url("INF http://127.0.0.1:3000"), None);
        assert_eq!(extract_trycloudflare_url("INF https://.trycloudflare.com"), None);
    }

    #[test]
    fn parses_lhr_life_url_from_ssh_output() {
        let line = "c8e3f9a1b2d4e5.lhr.life tunneled with tls termination, https://c8e3f9a1b2d4e5.lhr.life";
        assert_eq!(
            extract_lhr_url(line).as_deref(),
            Some("https://c8e3f9a1b2d4e5.lhr.life")
        );
        let colored = "\x1b[32mhttps://a1b2c3.lhr.life\x1b[0m";
        assert_eq!(extract_lhr_url(colored).as_deref(), Some("https://a1b2c3.lhr.life"));
    }

    #[test]
    fn ignores_invalid_lhr_urls() {
        assert_eq!(extract_lhr_url("https://localhost.run/docs"), None);
        assert_eq!(extract_lhr_url("https://.lhr.life"), None);
        assert_eq!(extract_lhr_url("http://abc123.lhr.life"), None);
    }

    #[test]
    fn manager_starts_empty_and_clears_on_stop_all() {
        let events: Arc<Mutex<Vec<(String, serde_json::Value)>>> = Arc::new(Mutex::new(vec![]));
        let ev2 = events.clone();
        let emitter: Emitter = Arc::new(move |name, val| {
            ev2.lock().unwrap().push((name.to_string(), val));
        });
        let mgr = TunnelManager::new(emitter);
        assert!(mgr.get("p1").is_none());
        mgr.entries.lock().unwrap().insert(
            "p1".into(),
            TunnelEntry {
                gen: 1,
                port: 3000,
                url: "https://demo.lhr.life".into(),
                pid: 0,
                provider: TunnelProvider::Ssh,
                reachable: Some(true),
                reachability_error: None,
            },
        );
        assert!(mgr.get("p1").is_some());
        mgr.stop_all_blocking();
        assert!(mgr.get("p1").is_none());
        let recorded = events.lock().unwrap();
        assert!(recorded
            .iter()
            .any(|(name, v)| name == "tunnel://status" && v["projectId"] == "p1" && v["tunnel"].is_null()));
    }

    #[tokio::test]
    async fn gateway_failure_is_not_ready() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut s, _) = listener.accept().await.unwrap();
            let mut b = [0; 512];
            let _ = s.read(&mut b).await;
            s.write_all(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n")
                .await
                .unwrap()
        });
        let (ok, e) = check_url_reachable_with_timeout(&format!("http://{addr}"), Duration::from_secs(1)).await;
        assert!(!ok && e.unwrap().contains("502"));
    }
    #[tokio::test]
    async fn reachability_check_detects_ok_and_closed_endpoints() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let ok_port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            loop {
                let Ok((mut s, _)) = listener.accept().await else { break };
                let mut buf = [0u8; 512];
                let _ = s.read(&mut buf).await;
                let _ = s
                    .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK")
                    .await;
            }
        });

        let (ok, err) =
            check_url_reachable_with_timeout(&format!("http://127.0.0.1:{ok_port}"), Duration::from_secs(2)).await;
        assert!(ok, "expected reachable local server, got err: {err:?}");
        assert!(err.is_none());

        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = closed.local_addr().unwrap().port();
        drop(closed);
        let (ok2, err2) = check_url_reachable_with_timeout(
            &format!("http://127.0.0.1:{closed_port}"),
            Duration::from_millis(800),
        )
        .await;
        assert!(!ok2);
        assert!(err2.is_some());
    }
}
