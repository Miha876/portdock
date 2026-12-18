//! Process supervisor: start/stop projects, stream logs, report stats.

use crate::config::{Project, ProjectKind};
use crate::error::{AppError, Result};
use crate::events::{emit, Emitter};
use crate::platform;
use crate::radar::probe;
use crate::static_server::{self, ServerHandle};
use crate::sys::SharedSys;
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::sync::mpsc;

const LOG_CAP: usize = 5000;
const STARTUP_HTTP_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Starting,
    Running,
    NoHttp,
    Stopped,
    Error,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfo {
    pub id: String,
    pub status: Status,
    pub pid: Option<u32>,
    pub port: u16,
    pub uptime_secs: u64,
    pub cpu: f32,
    pub mem_bytes: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LogLine {
    pub id: String,
    pub stream: &'static str,
    pub ts: u64,
    pub text: String,
}

enum Kind {
    Static(ServerHandle),
    Process,
}

struct Entry {
    gen: u64,
    status: Status,
    pid: Option<u32>,
    port: u16,
    started: Instant,
    stopping: bool,
    kind: Kind,
}

pub struct Runtime {
    emitter: Emitter,
    sys: Arc<SharedSys>,
    entries: Mutex<HashMap<String, Entry>>,
    logs: Mutex<HashMap<String, VecDeque<LogLine>>>,
    log_tx: mpsc::UnboundedSender<LogLine>,
    gen: AtomicU64,
    startup_timeout: Duration,
}

fn now_ms() -> u64 {
    crate::config::store::now_ms()
}

impl Runtime {
    pub fn new(emitter: Emitter, sys: Arc<SharedSys>) -> Arc<Self> {
        Self::with_startup_timeout(emitter, sys, STARTUP_HTTP_TIMEOUT)
    }

    pub fn with_startup_timeout(emitter: Emitter, sys: Arc<SharedSys>, startup_timeout: Duration) -> Arc<Self> {
        let (log_tx, mut rx) = mpsc::unbounded_channel::<LogLine>();
        let rt = Arc::new(Self {
            emitter,
            sys,
            entries: Mutex::new(HashMap::new()),
            logs: Mutex::new(HashMap::new()),
            log_tx,
            gen: AtomicU64::new(0),
            startup_timeout,
        });
        // Log batcher: store lines in per-project ring buffers and emit them in ~50 ms batches.
        let me = rt.clone();
        tauri::async_runtime::spawn(async move {
            while let Some(first) = rx.recv().await {
                let mut batch = vec![first];
                while batch.len() < 500 {
                    match rx.try_recv() {
                        Ok(l) => batch.push(l),
                        Err(_) => break,
                    }
                }
                {
                    let mut g = me.logs.lock().unwrap();
                    for l in &batch {
                        let q = g.entry(l.id.clone()).or_default();
                        if q.len() >= LOG_CAP {
                            q.pop_front();
                        }
                        q.push_back(l.clone());
                    }
                }
                emit(&me.emitter, "log://batch", &batch);
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        });
        rt
    }

    fn log(&self, id: &str, stream: &'static str, text: impl Into<String>) {
        let _ = self.log_tx.send(LogLine {
            id: id.into(),
            stream,
            ts: now_ms(),
            text: text.into(),
        });
    }

    pub fn logs(&self, id: &str) -> Vec<LogLine> {
        self.logs
            .lock()
            .unwrap()
            .get(id)
            .map(|q| q.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn clear_logs(&self, id: &str) {
        self.logs.lock().unwrap().remove(id);
    }

    /// port -> project id for everything currently running under PortDock.
    pub fn managed_ports(&self) -> HashMap<u16, String> {
        self.entries
            .lock()
            .unwrap()
            .iter()
            .map(|(id, e)| (e.port, id.clone()))
            .collect()
    }

    pub fn is_active(&self, id: &str) -> bool {
        self.entries.lock().unwrap().contains_key(id)
    }

    fn emit_status(&self, id: &str, status: Status, pid: Option<u32>, port: u16) {
        let info = RuntimeInfo {
            id: id.into(),
            status,
            pid,
            port,
            uptime_secs: 0,
            cpu: 0.0,
            mem_bytes: 0,
        };
        emit(&self.emitter, "runtime://status", &info);
    }

    pub async fn start(self: &Arc<Self>, p: &Project) -> Result<()> {
        if self.is_active(&p.id) {
            return Err(AppError::msg(format!("'{}' is already running", p.name)));
        }
        let port = p.port;
        let busy = tauri::async_runtime::spawn_blocking(move || match platform::listeners() {
            Ok(list) => list.iter().any(|l| l.port == port),
            Err(_) => std::net::TcpListener::bind(("127.0.0.1", port)).is_err(),
        })
        .await
        .map_err(|e| AppError::msg(e.to_string()))?;
        if busy {
            return Err(AppError::msg(format!(
                "Port {} is already in use by another process",
                p.port
            )));
        }
        let gen = self.gen.fetch_add(1, Ordering::SeqCst) + 1;

        if p.kind == ProjectKind::Static {
            let handle = static_server::start(p.path.clone().into(), p.port, p.lan_access)?;
            let host = if p.lan_access { "0.0.0.0" } else { "127.0.0.1" };
            self.entries.lock().unwrap().insert(
                p.id.clone(),
                Entry {
                    gen,
                    status: Status::Running,
                    pid: None,
                    port: p.port,
                    started: Instant::now(),
                    stopping: false,
                    kind: Kind::Static(handle),
                },
            );
            self.log(
                &p.id,
                "system",
                format!("[portdock] serving {} on http://{host}:{}", p.path, p.port),
            );
            self.emit_status(&p.id, Status::Running, None, p.port);
            emit(
                &self.emitter,
                "runtime://ready",
                &serde_json::json!({ "id": p.id, "port": p.port }),
            );
            return Ok(());
        }

        let template = p
            .command
            .as_deref()
            .filter(|c| !c.trim().is_empty())
            .ok_or_else(|| AppError::msg("No start command configured for this project"))?;
        let cmdline = template.replace("{PORT}", &p.port.to_string());

        let mut cmd = platform::shell_command(&cmdline);
        cmd.current_dir(&p.path)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if !p.port_env_var.trim().is_empty() {
            cmd.env(p.port_env_var.trim(), p.port.to_string());
        }
        cmd.envs(&p.env);
        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::msg(format!("Failed to start '{cmdline}': {e}")))?;
        let pid = child.id().ok_or_else(|| AppError::msg("Process exited immediately"))?;
        platform::bind_to_app_lifetime(pid);

        self.log(
            &p.id,
            "system",
            format!("[portdock] $ {cmdline}  (pid {pid}, port {})", p.port),
        );
        if let Some(o) = child.stdout.take() {
            self.pipe(o, p.id.clone(), "stdout");
        }
        if let Some(e) = child.stderr.take() {
            self.pipe(e, p.id.clone(), "stderr");
        }
        self.entries.lock().unwrap().insert(
            p.id.clone(),
            Entry {
                gen,
                status: Status::Starting,
                pid: Some(pid),
                port: p.port,
                started: Instant::now(),
                stopping: false,
                kind: Kind::Process,
            },
        );
        self.emit_status(&p.id, Status::Starting, Some(pid), p.port);

        let me = self.clone();
        let id = p.id.clone();
        tauri::async_runtime::spawn(async move {
            let code = child.wait().await.ok().and_then(|s| s.code());
            me.finish(&id, gen, code);
        });

        let me = self.clone();
        let (id, port) = (p.id.clone(), p.port);
        let timeout = self.startup_timeout;
        tauri::async_runtime::spawn(async move {
            let deadline = Instant::now() + timeout;
            while Instant::now() < deadline {
                tokio::time::sleep(Duration::from_millis(300)).await;
                if !me.is_gen(&id, gen) {
                    return;
                }
                if probe::probe("127.0.0.1", port).await.is_some() || probe::probe("[::1]", port).await.is_some() {
                    me.set_running(&id, gen);
                    return;
                }
            }
            if !me.is_gen(&id, gen) {
                return;
            }
            me.set_no_http(&id, gen, timeout);
            // Keep checking quietly so slow servers still promote to Running if they come up later.
            loop {
                tokio::time::sleep(Duration::from_secs(2)).await;
                if !me.is_gen(&id, gen) {
                    return;
                }
                if probe::probe("127.0.0.1", port).await.is_some() || probe::probe("[::1]", port).await.is_some() {
                    me.set_running(&id, gen);
                    return;
                }
            }
        });
        Ok(())
    }

    fn pipe<R: AsyncRead + Unpin + Send + 'static>(&self, r: R, id: String, stream: &'static str) {
        let tx = self.log_tx.clone();
        tauri::async_runtime::spawn(async move {
            let mut rd = BufReader::new(r);
            let mut buf = Vec::new();
            loop {
                buf.clear();
                match rd.read_until(b'\n', &mut buf).await {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {
                        let text = String::from_utf8_lossy(&buf).trim_end_matches(['\r', '\n']).to_string();
                        let _ = tx.send(LogLine {
                            id: id.clone(),
                            stream,
                            ts: now_ms(),
                            text,
                        });
                    }
                }
            }
        });
    }

    fn is_gen(&self, id: &str, gen: u64) -> bool {
        self.entries
            .lock()
            .unwrap()
            .get(id)
            .map(|e| e.gen == gen)
            .unwrap_or(false)
    }

    fn set_no_http(&self, id: &str, gen: u64, timeout: Duration) {
        let (pid, port) = {
            let mut g = self.entries.lock().unwrap();
            let Some(e) = g.get_mut(id).filter(|e| e.gen == gen && e.status == Status::Starting) else {
                return;
            };
            e.status = Status::NoHttp;
            (e.pid, e.port)
        };
        self.log(
            id,
            "system",
            format!(
                "[portdock] process is running, but port {port} did not answer over HTTP within {} s — check logs",
                timeout.as_secs().max(1)
            ),
        );
        self.emit_status(id, Status::NoHttp, pid, port);
    }

    fn set_running(&self, id: &str, gen: u64) {
        let (pid, port) = {
            let mut g = self.entries.lock().unwrap();
            let Some(e) = g.get_mut(id).filter(|e| e.gen == gen) else {
                return;
            };
            e.status = Status::Running;
            (e.pid, e.port)
        };
        self.log(id, "system", format!("[portdock] ready on http://localhost:{port}"));
        self.emit_status(id, Status::Running, pid, port);
        emit(
            &self.emitter,
            "runtime://ready",
            &serde_json::json!({ "id": id, "port": port }),
        );
    }

    fn finish(&self, id: &str, gen: u64, code: Option<i32>) {
        let removed = {
            let mut g = self.entries.lock().unwrap();
            if g.get(id).map(|e| e.gen) == Some(gen) {
                g.remove(id)
            } else {
                None
            }
        };
        let Some(e) = removed else { return };
        let status = if e.stopping || code == Some(0) {
            Status::Stopped
        } else {
            Status::Error
        };
        self.log(
            id,
            "system",
            format!(
                "[portdock] process exited (code {})",
                code.map(|c| c.to_string()).unwrap_or("?".into())
            ),
        );
        self.emit_status(id, status, None, e.port);
    }

    pub async fn stop(self: &Arc<Self>, id: &str) -> Result<()> {
        let (pid, port, is_static) = {
            let mut g = self.entries.lock().unwrap();
            let Some(e) = g.get_mut(id) else { return Ok(()) };
            e.stopping = true;
            (e.pid, e.port, matches!(e.kind, Kind::Static(_)))
        };
        if is_static {
            let removed = self.entries.lock().unwrap().remove(id);
            if let Some(Entry {
                kind: Kind::Static(h), ..
            }) = removed
            {
                h.abort();
            }
            self.log(id, "system", "[portdock] static server stopped");
            self.emit_status(id, Status::Stopped, None, port);
            return Ok(());
        }
        if let Some(pid) = pid {
            self.log(id, "system", format!("[portdock] stopping process tree (pid {pid})"));
            tauri::async_runtime::spawn_blocking(move || platform::kill_tree(pid))
                .await
                .map_err(|e| AppError::msg(e.to_string()))??;
        }
        for _ in 0..50 {
            if !self.is_active(id) {
                return Ok(());
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        Err(AppError::msg("Process did not exit in time"))
    }

    pub async fn restart(self: &Arc<Self>, p: &Project) -> Result<()> {
        self.stop(&p.id).await?;
        self.start(p).await
    }

    /// Current state of all active projects; refreshes CPU/RAM samples when `refresh` is true.
    pub async fn snapshot(self: &Arc<Self>, refresh: bool) -> Vec<RuntimeInfo> {
        if refresh {
            let sys = self.sys.clone();
            let _ = tauri::async_runtime::spawn_blocking(move || sys.refresh()).await;
        }
        let g = self.entries.lock().unwrap();
        g.iter()
            .map(|(id, e)| {
                let (cpu, mem) = e.pid.and_then(|p| self.sys.tree_stats(p)).unwrap_or((0.0, 0));
                RuntimeInfo {
                    id: id.clone(),
                    status: e.status,
                    pid: e.pid,
                    port: e.port,
                    uptime_secs: e.started.elapsed().as_secs(),
                    cpu,
                    mem_bytes: mem,
                }
            })
            .collect()
    }

    pub fn spawn_stats_loop(self: &Arc<Self>) {
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(1)).await;
                if me.entries.lock().unwrap().is_empty() {
                    continue;
                }
                let snap = me.snapshot(true).await;
                emit(&me.emitter, "runtime://stats", &snap);
            }
        });
    }

    /// Synchronous shutdown for app exit or Stop All: kill every process tree, stop static servers,
    /// and notify the frontend so cards transition to Stopped immediately.
    pub fn stop_all_blocking(&self) {
        let drained: Vec<(String, Entry)> = self.entries.lock().unwrap().drain().collect();
        for (id, e) in drained {
            match e.kind {
                Kind::Static(h) => {
                    h.abort();
                    self.log(&id, "system", "[portdock] static server stopped");
                }
                Kind::Process => {
                    if let Some(pid) = e.pid {
                        self.log(&id, "system", format!("[portdock] stopping process tree (pid {pid})"));
                        let _ = platform::kill_tree(pid);
                    }
                }
            }
            self.emit_status(&id, Status::Stopped, None, e.port);
        }
        let empty: Vec<RuntimeInfo> = Vec::new();
        emit(&self.emitter, "runtime://changed", &empty);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    type Events = Arc<Mutex<Vec<(String, serde_json::Value)>>>;

    fn make() -> (Arc<Runtime>, Events) {
        let ev: Events = Arc::new(Mutex::new(vec![]));
        let e2 = ev.clone();
        let rt = Runtime::new(
            Arc::new(move |n, v| e2.lock().unwrap().push((n.to_string(), v))),
            Arc::new(SharedSys::new()),
        );
        (rt, ev)
    }

    fn free_port() -> u16 {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        l.local_addr().unwrap().port()
    }

    fn tmp(files: &[(&str, &str)]) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("portdock-rt-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        for (n, c) in files {
            std::fs::write(d.join(n), c).unwrap();
        }
        d
    }

    fn project(dir: &std::path::Path, kind: ProjectKind, command: Option<&str>, port: u16) -> Project {
        Project {
            id: uuid::Uuid::new_v4().to_string(),
            name: "t".into(),
            path: dir.to_string_lossy().into(),
            kind,
            command: command.map(|s| s.to_string()),
            port,
            env: BTreeMap::new(),
            port_env_var: "PORT".into(),
            auto_start: false,
            pinned: false,
            lan_access: false,
            created_at: 0,
        }
    }

    async fn wait_for<F: Fn() -> bool>(f: F, secs: u64) -> bool {
        for _ in 0..(secs * 20) {
            if f() {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        false
    }

    fn port_is_free(port: u16) -> bool {
        std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
    }

    const SERVER_JS: &str = "const http=require('http');http.createServer((q,s)=>s.end('<title>Node OK</title>')).listen(process.env.PORT,'127.0.0.1',()=>console.log('listening on '+process.env.PORT));";

    #[tokio::test]
    async fn static_server_serves_and_releases_port() {
        let (rt, _) = make();
        let dir = tmp(&[("index.html", "<title>Static OK</title>")]);
        let port = free_port();
        let p = project(&dir, ProjectKind::Static, None, port);
        rt.start(&p).await.unwrap();
        assert!(rt.start(&p).await.is_err(), "double start must fail");
        let r = probe::probe("127.0.0.1", port)
            .await
            .expect("static server should answer");
        assert_eq!(r.title.as_deref(), Some("Static OK"));
        assert!(
            wait_for(
                || rt
                    .logs(&p.id)
                    .iter()
                    .any(|l| l.text.contains(&format!("http://127.0.0.1:{port}"))),
                3
            )
            .await,
            "default static server should bind to 127.0.0.1"
        );
        rt.stop(&p.id).await.unwrap();
        assert!(
            wait_for(|| port_is_free(port), 5).await,
            "port should be released after stop"
        );
        assert!(!rt.is_active(&p.id));
    }

    #[tokio::test]
    async fn node_process_lifecycle_logs_and_tree_kill() {
        let (rt, events) = make();
        let dir = tmp(&[("server.js", SERVER_JS)]);
        let port = free_port();
        let p = project(&dir, ProjectKind::Node, Some("node server.js"), port);
        rt.start(&p).await.unwrap();

        assert!(
            wait_for(|| rt.snapshot_status(&p.id) == Some(Status::Running), 20).await,
            "should become running"
        );
        let r = probe::probe("127.0.0.1", port)
            .await
            .expect("node server should answer");
        assert_eq!(r.title.as_deref(), Some("Node OK"));
        assert_eq!(rt.managed_ports().get(&port), Some(&p.id));

        let snap = rt.snapshot(true).await;
        assert!(snap[0].mem_bytes > 0, "tree memory should be reported");

        assert!(
            wait_for(|| rt.logs(&p.id).iter().any(|l| l.text.contains("listening on")), 5).await,
            "stdout should be captured"
        );
        assert!(events.lock().unwrap().iter().any(|(n, _)| n == "log://batch"));

        rt.stop(&p.id).await.unwrap();
        assert!(
            wait_for(|| port_is_free(port), 5).await,
            "node child must die with the cmd tree"
        );
        assert!(rt.managed_ports().is_empty());
    }

    #[tokio::test]
    async fn crashing_process_reports_error() {
        let (rt, events) = make();
        let dir = tmp(&[("boom.js", "console.error('boom');process.exit(3)")]);
        let p = project(&dir, ProjectKind::Node, Some("node boom.js"), free_port());
        rt.start(&p).await.unwrap();
        assert!(wait_for(|| !rt.is_active(&p.id), 10).await);
        assert!(
            wait_for(
                || events
                    .lock()
                    .unwrap()
                    .iter()
                    .any(|(n, v)| n == "runtime://status" && v["status"] == "error"),
                3
            )
            .await
        );
        assert!(
            wait_for(
                || rt.logs(&p.id).iter().any(|l| l.stream == "stderr" && l.text == "boom"),
                3
            )
            .await
        );
    }

    #[tokio::test]
    async fn refuses_busy_port_and_missing_command() {
        let (rt, _) = make();
        let dir = tmp(&[("index.html", "x")]);
        let held = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let busy = held.local_addr().unwrap().port();
        assert!(rt.start(&project(&dir, ProjectKind::Static, None, busy)).await.is_err());
        assert!(rt
            .start(&project(&dir, ProjectKind::Node, None, free_port()))
            .await
            .is_err());
    }

    #[tokio::test]
    async fn stop_all_blocking_kills_everything() {
        let (rt, events) = make();
        let dir = tmp(&[("server.js", SERVER_JS)]);
        let port = free_port();
        let p = project(&dir, ProjectKind::Node, Some("node server.js"), port);
        rt.start(&p).await.unwrap();
        assert!(wait_for(|| !port_is_free(port), 20).await);
        rt.stop_all_blocking();
        assert!(wait_for(|| port_is_free(port), 5).await);
        let evs = events.lock().unwrap();
        assert!(
            evs.iter()
                .any(|(n, v)| n == "runtime://status" && v["id"] == p.id && v["status"] == "stopped"),
            "stop_all_blocking must emit runtime://status stopped"
        );
        assert!(
            evs.iter()
                .any(|(n, v)| n == "runtime://changed" && v.as_array().map(|a| a.is_empty()).unwrap_or(false)),
            "stop_all_blocking must emit runtime://changed snapshot"
        );
    }

    #[tokio::test]
    async fn unresponsive_process_transitions_to_no_http() {
        let ev: Events = Arc::new(Mutex::new(vec![]));
        let e2 = ev.clone();
        let rt = Runtime::with_startup_timeout(
            Arc::new(move |n, v| e2.lock().unwrap().push((n.to_string(), v))),
            Arc::new(SharedSys::new()),
            Duration::from_millis(700),
        );
        let dir = tmp(&[("idle.js", "setInterval(() => {}, 1000);")]);
        let port = free_port();
        let p = project(&dir, ProjectKind::Node, Some("node idle.js"), port);
        rt.start(&p).await.unwrap();

        assert!(
            wait_for(|| rt.snapshot_status(&p.id) == Some(Status::NoHttp), 5).await,
            "unresponsive process should transition from Starting to NoHttp"
        );
        assert!(
            ev.lock()
                .unwrap()
                .iter()
                .any(|(n, v)| n == "runtime://status" && v["id"] == p.id && v["status"] == "no_http"),
            "runtime://status should emit no_http"
        );
        rt.stop(&p.id).await.unwrap();
        assert!(!rt.is_active(&p.id));
    }

    impl Runtime {
        fn snapshot_status(&self, id: &str) -> Option<Status> {
            self.entries.lock().unwrap().get(id).map(|e| e.status)
        }
    }
}
