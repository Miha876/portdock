use crate::error::{AppError, Result};
use crate::events::{emit, Emitter};
use crate::platform;
use crate::state::AppState;
use regex::Regex;
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::State;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::sync::mpsc;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const TUNNEL_START_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TunnelInfo {
    pub project_id: String,
    pub port: u16,
    pub url: String,
    pub pid: u32,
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
        self.entries.lock().unwrap().get(project_id).map(|e| TunnelInfo {
            project_id: project_id.to_string(),
            port: e.port,
            url: e.url.clone(),
            pid: e.pid,
        })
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

    pub async fn start(self: &Arc<Self>, project_id: String, port: u16) -> Result<TunnelInfo> {
        // Reuse existing active tunnel if it already targets the same port.
        if let Some(existing) = self.get(&project_id) {
            if existing.port == port {
                return Ok(existing);
            }
            self.stop(&project_id).await?;
        }

        let bin = find_cloudflared().ok_or_else(|| {
            AppError::msg("cloudflared is not installed (install with: winget install Cloudflare.cloudflared)")
        })?;

        let target_url = format!("http://127.0.0.1:{port}");
        let mut cmd = tokio::process::Command::new(&bin);
        cmd.args(["tunnel", "--no-autoupdate", "--url", &target_url])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::msg(format!("Failed to start cloudflared: {e}")))?;
        let pid = child
            .id()
            .ok_or_else(|| AppError::msg("cloudflared exited immediately"))?;
        platform::bind_to_app_lifetime(pid);

        let (url_tx, mut url_rx) = mpsc::unbounded_channel::<String>();
        let last_err = Arc::new(Mutex::new(String::new()));

        if let Some(stdout) = child.stdout.take() {
            spawn_reader(stdout, url_tx.clone(), last_err.clone());
        }
        if let Some(stderr) = child.stderr.take() {
            spawn_reader(stderr, url_tx, last_err.clone());
        }

        let url = tokio::select! {
            found = url_rx.recv() => {
                match found {
                    Some(u) => u,
                    None => {
                        let _ = tauri::async_runtime::spawn_blocking(move || platform::kill_tree(pid)).await;
                        let detail = last_err.lock().unwrap().clone();
                        return Err(AppError::msg(if detail.is_empty() {
                            "cloudflared closed before providing a tunnel URL".into()
                        } else {
                            format!("cloudflared exited: {detail}")
                        }));
                    }
                }
            }
            status = child.wait() => {
                let detail = last_err.lock().unwrap().clone();
                let code = status.ok().and_then(|s| s.code());
                return Err(AppError::msg(if !detail.is_empty() {
                    format!("cloudflared exited: {detail}")
                } else {
                    format!("cloudflared exited early (code {})", code.map(|c| c.to_string()).unwrap_or_else(|| "?".into()))
                }));
            }
            _ = tokio::time::sleep(TUNNEL_START_TIMEOUT) => {
                let _ = tauri::async_runtime::spawn_blocking(move || platform::kill_tree(pid)).await;
                return Err(AppError::msg("Timed out waiting for Cloudflare tunnel URL"));
            }
        };

        let gen = self.gen.fetch_add(1, Ordering::SeqCst) + 1;
        let info = TunnelInfo {
            project_id: project_id.clone(),
            port,
            url: url.clone(),
            pid,
        };

        // If another concurrent start raced us for the same project, kill the superseded one.
        let replaced_pid = {
            let mut g = self.entries.lock().unwrap();
            g.insert(
                project_id.clone(),
                TunnelEntry {
                    gen,
                    port,
                    url,
                    pid,
                },
            )
            .map(|old| old.pid)
        };
        if let Some(old_pid) = replaced_pid {
            let _ = tauri::async_runtime::spawn_blocking(move || platform::kill_tree(old_pid)).await;
        }

        self.emit_status(&project_id, Some(info.clone()));

        let me = self.clone();
        let watch_id = project_id.clone();
        tauri::async_runtime::spawn(async move {
            let _ = child.wait().await;
            me.on_exit(&watch_id, gen);
        });

        Ok(info)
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

fn spawn_reader<R: AsyncRead + Unpin + Send + 'static>(
    r: R,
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
                    let line = String::from_utf8_lossy(&buf)
                        .trim_end_matches(['\r', '\n'])
                        .to_string();
                    if !sent {
                        if let Some(url) = extract_trycloudflare_url(&line) {
                            let _ = url_tx.send(url);
                            sent = true;
                        } else {
                            let trimmed = line.trim();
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

/// Extract a `https://<slug>.trycloudflare.com` URL from a cloudflared log line.
pub fn extract_trycloudflare_url(line: &str) -> Option<String> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com").expect("valid regex")
    });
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

#[tauri::command]
pub fn check_cloudflared() -> bool {
    find_cloudflared().is_some()
}

#[tauri::command]
pub fn get_tunnel(state: State<'_, AppState>, project_id: String) -> Option<TunnelInfo> {
    state.tunnels.get(&project_id)
}

#[tauri::command]
pub async fn start_tunnel(state: State<'_, AppState>, project_id: String) -> Result<TunnelInfo> {
    let project = state.store.get(&project_id)?;
    state.tunnels.start(project.id, project.port).await
}

#[tauri::command]
pub async fn stop_tunnel(state: State<'_, AppState>, project_id: String) -> Result<()> {
    state.tunnels.stop(&project_id).await
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn manager_starts_empty_and_clears_on_stop_all() {
        let emitter: Emitter = Arc::new(|_, _| {});
        let mgr = TunnelManager::new(emitter);
        assert!(mgr.get("p1").is_none());
        mgr.stop_all_blocking();
        assert!(mgr.get("p1").is_none());
    }
}
