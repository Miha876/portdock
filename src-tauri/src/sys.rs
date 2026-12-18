//! Shared sysinfo handle used by the radar and runtime stats.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

#[derive(Debug, Clone)]
pub struct ProcInfo {
    pub name: String,
    pub exe: Option<PathBuf>,
    pub cwd: Option<PathBuf>,
    pub started: u64,
    pub mem_bytes: u64,
}

pub struct SharedSys(Mutex<System>);

impl SharedSys {
    pub fn new() -> Self {
        Self(Mutex::new(System::new()))
    }

    pub fn refresh(&self) {
        let kind = ProcessRefreshKind::nothing()
            .with_memory()
            .with_cpu()
            .with_exe(UpdateKind::OnlyIfNotSet)
            .with_cwd(UpdateKind::OnlyIfNotSet);
        self.0
            .lock()
            .unwrap()
            .refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
    }

    /// Snapshot of info for the given PIDs (after the last `refresh`).
    pub fn infos(&self, pids: &[u32]) -> HashMap<u32, ProcInfo> {
        let sys = self.0.lock().unwrap();
        pids.iter()
            .filter_map(|&pid| {
                let p = sys.process(Pid::from_u32(pid))?;
                Some((
                    pid,
                    ProcInfo {
                        name: p.name().to_string_lossy().to_string(),
                        exe: p.exe().map(|e| e.to_path_buf()),
                        cwd: p.cwd().map(|e| e.to_path_buf()),
                        started: p.start_time(),
                        mem_bytes: p.memory(),
                    },
                ))
            })
            .collect()
    }

    /// Summed (CPU %, RSS bytes) of a process and all its descendants. CPU is normalised to 0-100 of the whole machine.
    pub fn tree_stats(&self, root: u32) -> Option<(f32, u64)> {
        let sys = self.0.lock().unwrap();
        sys.process(Pid::from_u32(root))?;
        let mut ids = vec![Pid::from_u32(root)];
        let mut i = 0;
        while i < ids.len() {
            let cur = ids[i];
            for (pid, p) in sys.processes() {
                if p.parent() == Some(cur) && !ids.contains(pid) {
                    ids.push(*pid);
                }
            }
            i += 1;
        }
        let (mut cpu, mut mem) = (0f32, 0u64);
        for id in ids {
            if let Some(p) = sys.process(id) {
                cpu += p.cpu_usage();
                mem += p.memory();
            }
        }
        let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1) as f32;
        Some((cpu / cores, mem))
    }
}
