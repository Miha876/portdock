use super::projects::draft_from_detection;
use crate::config::Project;
use crate::detect;
use crate::error::{AppError, Result};
use crate::platform;
use crate::radar::{RadarEntry, RadarMode};
use crate::state::AppState;
use std::path::PathBuf;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn scan_ports_now(state: State<'_, AppState>) -> Result<Vec<RadarEntry>> {
    Ok(state.radar.scan_and_store().await?.0)
}

#[tauri::command]
pub fn get_radar(state: State<'_, AppState>) -> Vec<RadarEntry> {
    state.radar.latest()
}

#[tauri::command]
pub fn set_radar_mode(state: State<'_, AppState>, mode: String) -> Result<()> {
    let parsed: RadarMode = mode.parse()?;
    state.radar.set_mode(parsed);
    Ok(())
}

/// Kill only a PID that is currently the owner of a listening port we have seen.
#[tauri::command]
pub async fn kill_port_process(state: State<'_, AppState>, port: u16, pid: u32, started: u64) -> Result<()> {
    stop_verified(&state, port, pid, started).await
}

pub async fn stop_verified(state: &AppState, port: u16, pid: u32, started: u64) -> Result<()> {
    let entry = state.radar.find(port, pid)?;
    if pid <= 4
        || pid == std::process::id()
        || entry.managed_by.is_some()
        || started == 0
        || entry.started != started
    {
        return Err(AppError::msg("Protected process or stale selection. Refresh radar."));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let sys = crate::sys::SharedSys::new();
        sys.refresh();
        let info = sys
            .infos(&[pid])
            .remove(&pid)
            .ok_or_else(|| AppError::msg("Process exited"))?;
        let exe = info.exe.ok_or_else(|| AppError::msg("Cannot verify process path"))?;
        let protected = std::env::var_os("SystemRoot").is_some_and(|root| {
            exe.to_string_lossy()
                .to_lowercase()
                .starts_with(&root.to_string_lossy().to_lowercase())
        });
        if protected
            || info.started != started
            || entry.exe_path.as_deref() != exe.to_str()
            || matches!(
                info.name.to_ascii_lowercase().trim_end_matches(".exe"),
                "system"
                    | "lsass"
                    | "services"
                    | "wininit"
                    | "winlogon"
                    | "csrss"
                    | "smss"
                    | "svchost"
                    | "explorer"
                    | "dwm"
                    | "registry"
            )
        {
            return Err(AppError::msg("Protected process or process identity changed"));
        }
        let owners: Vec<_> = platform::listeners()?.into_iter().filter(|l| l.port == port).collect();
        if !owners.iter().any(|l| l.addr == entry.address && l.pid == pid) || owners.iter().any(|l| l.pid != pid) {
            return Err(AppError::msg("Ambiguous or changed port owner. Refresh radar."));
        }
        platform::kill_tree(pid)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
pub fn import_radar_entry(app: AppHandle, state: State<'_, AppState>, port: u16, pid: u32) -> Result<Project> {
    let e = state.radar.find(port, pid)?;
    let dir = e
        .cwd
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .or_else(|| {
            e.exe_path
                .as_ref()
                .and_then(|x| PathBuf::from(x).parent().map(|p| p.to_path_buf()))
        })
        .ok_or_else(|| AppError::msg("Cannot determine the project folder for this process"))?;
    let det = detect::detect(&dir);
    let name = e.title.clone().filter(|t| !t.is_empty()).or(Some(det.name.clone()));
    let p = state
        .store
        .add(draft_from_detection(dir.to_string_lossy().into(), det, port, name))?;
    crate::tray::refresh(&app);
    Ok(p)
}
