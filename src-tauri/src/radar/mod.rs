pub mod probe;

use crate::config::ConfigStore;
use crate::error::{AppError, Result};
use crate::events::{emit, Emitter};
use crate::platform::{self, Listener};
use crate::sys::SharedSys;
use serde::Serialize;
use std::collections::HashMap;
use std::str::FromStr;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::Notify;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum RadarMode {
    Paused = 0,
    Background = 1,
    Active = 2,
}

impl RadarMode {
    pub fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Paused,
            2 => Self::Active,
            _ => Self::Background,
        }
    }

    /// Scan interval in seconds for this mode, or `None` when paused (0% CPU).
    pub fn interval_secs(self, base_secs: u64) -> Option<u64> {
        let base = base_secs.clamp(1, 60);
        match self {
            Self::Paused => None,
            Self::Active => Some(base),
            Self::Background => Some((base * 4).max(12)),
        }
    }
}

impl FromStr for RadarMode {
    type Err = AppError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "paused" => Ok(Self::Paused),
            "background" => Ok(Self::Background),
            "active" => Ok(Self::Active),
            other => Err(AppError::msg(format!("Unknown radar mode: {other}"))),
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RadarEntry {
    pub port: u16,
    pub pid: u32,
    pub started: u64,
    pub address: String,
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
    mode: AtomicU8,
    last_visible_mode: AtomicU8,
    notify: Notify,
}

impl Radar {
    pub fn new(sys: Arc<SharedSys>, managed: ManagedPorts) -> Arc<Self> {
        Arc::new(Self {
            sys,
            managed,
            latest: Mutex::new(vec![]),
            mode: AtomicU8::new(RadarMode::Background as u8),
            last_visible_mode: AtomicU8::new(RadarMode::Background as u8),
            notify: Notify::new(),
        })
    }

    pub fn mode(&self) -> RadarMode {
        RadarMode::from_u8(self.mode.load(Ordering::SeqCst))
    }

    pub fn set_mode(&self, mode: RadarMode) {
        if mode != RadarMode::Paused {
            self.last_visible_mode.store(mode as u8, Ordering::Relaxed);
        }
        let prev = RadarMode::from_u8(self.mode.swap(mode as u8, Ordering::SeqCst));
        if prev != mode {
            self.notify.notify_one();
        }
    }

    pub fn resume_visible(&self) {
        let target = RadarMode::from_u8(self.last_visible_mode.load(Ordering::Relaxed));
        self.set_mode(target);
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
                started: info.map_or(0, |i| i.started),
                address: l.addr.clone(),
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
        out.sort_by_key(|e| {
            (
                e.managed_by.is_none(),
                !e.is_dev_runtime,
                !e.is_web_project,
                e.port,
                e.pid,
            )
        });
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

    /// Adaptive background loop; sleeps with 0% CPU when paused, scans immediately on mode wake-up,
    /// and emits `radar://update` only when the list changes.
    pub fn spawn_loop(self: &Arc<Self>, store: Arc<ConfigStore>, emitter: Emitter) {
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                let mode = me.mode();
                if mode.interval_secs(store.settings().radar_interval_secs).is_none() {
                    me.notify.notified().await;
                    continue;
                }

                if let Ok((list, changed)) = me.scan_and_store().await {
                    if changed {
                        emit(&emitter, "radar://update", &list);
                    }
                }

                let after_mode = me.mode();
                if after_mode != mode {
                    continue;
                }
                let Some(secs) = after_mode.interval_secs(store.settings().radar_interval_secs) else {
                    continue;
                };

                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_secs(secs)) => {}
                    _ = me.notify.notified() => {}
                }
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

    #[test]
    fn adaptive_radar_mode_intervals_and_transitions() {
        assert_eq!("paused".parse::<RadarMode>().unwrap(), RadarMode::Paused);
        assert_eq!("background".parse::<RadarMode>().unwrap(), RadarMode::Background);
        assert_eq!("active".parse::<RadarMode>().unwrap(), RadarMode::Active);
        assert!("bogus".parse::<RadarMode>().is_err());

        assert_eq!(RadarMode::Paused.interval_secs(3), None);
        assert_eq!(RadarMode::Active.interval_secs(3), Some(3));
        assert_eq!(RadarMode::Active.interval_secs(0), Some(1));
        assert_eq!(RadarMode::Background.interval_secs(1), Some(12));
        assert_eq!(RadarMode::Background.interval_secs(3), Some(12));
        assert_eq!(RadarMode::Background.interval_secs(5), Some(20));

        let radar = Radar::new(Arc::new(SharedSys::new()), Arc::new(HashMap::new));
        assert_eq!(radar.mode(), RadarMode::Background);

        radar.set_mode(RadarMode::Active);
        assert_eq!(radar.mode(), RadarMode::Active);

        radar.set_mode(RadarMode::Paused);
        assert_eq!(radar.mode(), RadarMode::Paused);

        // Resuming after tray hide restores the last visible mode (Active).
        radar.resume_visible();
        assert_eq!(radar.mode(), RadarMode::Active);
    }
}
