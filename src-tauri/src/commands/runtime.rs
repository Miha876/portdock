use crate::config::{Project, ProjectKind};
use crate::error::{AppError, Result};
use crate::platform;
use crate::runtime::{LogLine, RuntimeInfo};
use crate::state::AppState;
use serde::Serialize;
use std::path::Path;
use std::time::Duration;
use tauri::{Emitter, State};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub git_hash: String,
    pub build_date: String,
    pub os: String,
}

/// Determine the local IPv4 address of the default outbound interface without sending packets.
pub fn detect_lan_ip() -> Option<String> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    match socket.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(ip) if !ip.is_loopback() && !ip.is_unspecified() => Some(ip.to_string()),
        _ => None,
    }
}

#[tauri::command]
pub fn get_lan_ip() -> Option<String> {
    detect_lan_ip()
}

#[tauri::command]
pub fn get_app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").into(),
        git_hash: option_env!("PORTDOCK_GIT_HASH").unwrap_or("dev").into(),
        build_date: option_env!("PORTDOCK_BUILD_DATE").unwrap_or("").into(),
        os: platform::os_version(),
    }
}

fn project_of(state: &AppState, id: &str) -> Result<Project> {
    state.store.get(id)
}

#[tauri::command]
pub async fn start_project(state: State<'_, AppState>, id: String) -> Result<()> {
    let p = project_of(&state, &id)?;
    state.runtime.start(&p).await
}

#[tauri::command]
pub async fn stop_project(state: State<'_, AppState>, id: String) -> Result<()> {
    let _ = state.tunnels.stop(&id).await;
    state.runtime.stop(&id).await
}

#[tauri::command]
pub async fn stop_all_projects(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<()> {
    let rt = state.runtime.clone();
    let tn = state.tunnels.clone();
    tauri::async_runtime::spawn_blocking(move || {
        tn.stop_all_blocking();
        rt.stop_all_blocking();
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?;
    let snap = state.runtime.snapshot(false).await;
    let _ = app.emit("runtime://changed", &snap);
    crate::tray::refresh(&app);
    Ok(())
}

#[tauri::command]
pub async fn restart_project(state: State<'_, AppState>, id: String) -> Result<()> {
    let p = project_of(&state, &id)?;
    state.runtime.restart(&p).await
}

/// Kill any external process listening on the project's port, wait until the port is free,
/// then start the project under PortDock's supervision.
#[tauri::command]
pub async fn takeover_project(state: State<'_, AppState>, id: String) -> Result<()> {
    let p = project_of(&state, &id)?;
    let port = p.port;
    let me = std::process::id();

    let pids: Vec<u32> = tauri::async_runtime::spawn_blocking(platform::listeners)
        .await
        .map_err(|e| AppError::msg(e.to_string()))??
        .into_iter()
        .filter(|l| l.port == port && l.pid != 0 && l.pid != 4 && l.pid != me)
        .map(|l| l.pid)
        .collect();

    if !pids.is_empty() {
        tauri::async_runtime::spawn_blocking(move || -> Result<()> {
            for pid in pids {
                platform::kill_tree(pid)?;
            }
            Ok(())
        })
        .await
        .map_err(|e| AppError::msg(e.to_string()))??;

        for _ in 0..40 {
            let still_busy = tauri::async_runtime::spawn_blocking(platform::listeners)
                .await
                .map_err(|e| AppError::msg(e.to_string()))??
                .iter()
                .any(|l| l.port == port);
            if !still_busy {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }

    state.runtime.start(&p).await
}

#[tauri::command]
pub async fn list_runtime(state: State<'_, AppState>) -> Result<Vec<RuntimeInfo>> {
    Ok(state.runtime.snapshot(false).await)
}

#[tauri::command]
pub fn get_logs(state: State<'_, AppState>, id: String) -> Vec<LogLine> {
    state.runtime.logs(&id)
}

#[tauri::command]
pub fn clear_logs(state: State<'_, AppState>, id: String) {
    state.runtime.clear_logs(&id)
}

#[tauri::command]
pub fn open_in_browser(url: String) -> Result<()> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err(AppError::msg("Only http(s) URLs can be opened"));
    }
    platform::open_path_or_url(&url)
}

#[tauri::command]
pub fn open_folder(path: String) -> Result<()> {
    if !Path::new(&path).is_dir() {
        return Err(AppError::msg(format!("Folder does not exist: {path}")));
    }
    platform::open_path_or_url(&path)
}

#[tauri::command]
pub fn open_in_editor(path: String) -> Result<()> {
    if !Path::new(&path).is_dir() {
        return Err(AppError::msg(format!("Folder does not exist: {path}")));
    }
    platform::open_in_editor(&path)
}

#[tauri::command]
pub fn open_in_terminal(path: String) -> Result<()> {
    if !Path::new(&path).is_dir() {
        return Err(AppError::msg(format!("Folder does not exist: {path}")));
    }
    platform::open_in_terminal(&path)
}

#[allow(dead_code)]
fn _kind_is_static(p: &Project) -> bool {
    p.kind == ProjectKind::Static
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn get_lan_ip_returns_valid_non_loopback_ipv4_when_available() {
        if let Some(ip_str) = get_lan_ip() {
            let ip: std::net::Ipv4Addr = ip_str.parse().expect("get_lan_ip must return valid IPv4");
            assert!(!ip.is_loopback(), "LAN IP must not be loopback");
            assert!(!ip.is_unspecified(), "LAN IP must not be 0.0.0.0");
        }
    }
}
