pub mod probe;

use crate::config::ConfigStore;
use crate::error::{AppError, Result};
use crate::events::{emit, Emitter};
use crate::platform::{self, Listener};
use crate::sys::SharedSys;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RadarEntry {
    pub port: u16,
    pub pid: u32,
    pub process_name: String,
    pub exe_path: Option<String>,
    pub cwd: Option<String>,
    pub mem_bytes: u64,
    /// True if the port answered with any valid HTTP response.
    pub is_web: bool,
    /// True if this looks like a real website/web project (2xx/3xx HTML, not blacklisted).
    pub is_web_project: bool,
    pub is_dev_runtime: bool,
    pub http_status: Option<u16>,
    pub content_type: Option<String>,
    pub title: Option<String>,
    /// Id of the PortDock project that owns this port, if any.
    pub managed_by: Option<String>,
}

/// Map of port -> project id for projects currently running under PortDock.
pub type ManagedPorts = Arc<dyn Fn() -> HashMap<u16, String> + Send + Sync>;

pub struct Radar {
    sys: Arc<SharedSys>,
    managed: ManagedPorts,
    latest: Mutex<Vec<RadarEntry>>,
}

impl Radar {
    pub fn new(sys: Arc<SharedSys>, managed: ManagedPorts) -> Arc<Self> {
        Arc::new(Self { sys, managed, latest: Mutex::new(vec![]) })
    }

    pub fn latest(&self) -> Vec<RadarEntry> {
        self.latest.lock().unwrap().clone()
    }

    pub fn find(&self, port: u16, pid: u32) -> Result<RadarEntry> {
        self.latest()
            .into_iter()
            .find(|e| e.port == port && e.pid == pid)
            .ok_or_else(|| AppError::NotFound(format!("port {port} (pid {pid}) is no longer listening")))
    }

    /// One full scan: enumerate listeners, enrich with process info, probe HTTP concurrently.
    pub async fn scan(&self) -> Result<Vec<RadarEntry>> {
        let sys = self.sys.clone();
        let (listeners, infos) = tauri::async_runtime::spawn_blocking(move || -> Result<_> {
            let l: Vec<Listener> = platform::listeners()?;
            sys.refresh();
            let pids: Vec<u32> = l.iter().map(|x| x.pid).collect();
            Ok((l, sys.infos(&pids)))
        })
        .await
        .map_err(|e| AppError::msg(e.to_string()))??;

        // One entry per (port, pid); prefer the loopback address for probing.
        let mut uniq: HashMap<(u16, u32), Listener> = HashMap::new();
        for l in listeners {
            if l.pid == 0 || l.pid == 4 {
                continue; // System Idle / System kernel
            }
            uniq.entry((l.port, l.pid)).or_insert(l);
        }

        let mut set = tokio::task::JoinSet::new();
        for l in uniq.into_values() {
            set.spawn(async move {
                let r = probe::probe(l.probe_host(), l.port).await;
                (l, r)
            });
        }

        let managed = (self.managed)();
        let mut out = Vec::new();
        while let Some(Ok((l, r))) = set.join_next().await {
            let info = infos.get(&l.pid);
            let process_name = info.map(|i| i.name.clone()).unwrap_or_else(|| "unknown".into());
            let managed_by = managed.get(&l.port).cloned();
            let is_web_project = probe::is_web_project(&process_name, managed_by.as_deref(), r.as_ref());
            let is_dev_runtime = probe::is_dev_runtime(&process_name);
            out.push(RadarEntry {
                port: l.port,
                pid: l.pid,
                process_name,
                exe_path: info.and_then(|i| i.exe.as_ref()).map(|p| p.to_string_lossy().into()),
                cwd: info.and_then(|i| i.cwd.as_ref()).map(|p| p.to_string_lossy().into()),
                mem_bytes: info.map(|i| i.mem_bytes).unwrap_or(0),
                is_web: r.is_some(),
                is_web_project,
                is_dev_runtime,
                http_status: r.as_ref().map(|x| x.status),
                content_type: r.as_ref().and_then(|x| x.content_type.clone()),
                title: r.and_then(|x| x.title),
                managed_by,
            });
        }
        // Prioritize PortDock-managed, then dev runtimes, then websites, then port number.
        out.sort_by_key(|e| (
            e.managed_by.is_none(),
            !e.is_dev_runtime,
            !e.is_web_project,
            e.port,
            e.pid,
        ));
        Ok(out)
    }

    /// Scan, store and return whether the list changed.
    pub async fn scan_and_store(&self) -> Result<(Vec<RadarEntry>, bool)> {
        let fresh = self.scan().await?;
        let mut g = self.latest.lock().unwrap();
        let changed = *g != fresh;
        *g = fresh.clone();
        Ok((fresh, changed))
    }

    /// Background loop; emits `radar://update` only when the list changes.
    pub fn spawn_loop(self: &Arc<Self>, store: Arc<ConfigStore>, emitter: Emitter) {
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                if let Ok((list, changed)) = me.scan_and_store().await {
                    if changed {
                        emit(&emitter, "radar://update", &list);
                    }
                }
                let secs = store.settings().radar_interval_secs.clamp(1, 60);
                tokio::time::sleep(Duration::from_secs(secs)).await;
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[tokio::test]
    async fn scan_finds_own_web_server_and_marks_managed() {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        tokio::spawn(async move {
            loop {
                let Ok((mut s, _)) = l.accept().await else { break };
                let mut b = [0u8; 1024];
                let _ = s.read(&mut b).await;
                let _ = s.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 28\r\nConnection: close\r\n\r\n<title>Radar Test</title>   ").await;
            }
        });
        // Plain non-HTTP listener must be reported but flagged is_web = false.
        let raw = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let raw_port = raw.local_addr().unwrap().port();

        let radar = Radar::new(
            Arc::new(SharedSys::new()),
            Arc::new(move || HashMap::from([(port, "proj-1".to_string())])),
        );
        let (list, changed) = radar.scan_and_store().await.unwrap();
        assert!(changed);
        let me = list.iter().find(|e| e.port == port).expect("web server missing");
        assert!(me.is_web);
        assert!(me.is_web_project);
        assert_eq!(me.http_status, Some(200));
        assert_eq!(me.title.as_deref(), Some("Radar Test"));
        assert_eq!(me.pid, std::process::id());
        assert_eq!(me.managed_by.as_deref(), Some("proj-1"));
        assert!(me.mem_bytes > 0);
        assert!(me.exe_path.is_some());
        let r = list.iter().find(|e| e.port == raw_port).expect("raw listener missing");
        assert!(!r.is_web);
        assert!(!r.is_web_project);
        drop(raw);
        assert!(radar.find(port, std::process::id()).is_ok());
    }
}
