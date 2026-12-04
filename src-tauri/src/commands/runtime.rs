use crate::config::{Project, ProjectKind};
use crate::error::{AppError, Result};
use crate::platform;
use crate::runtime::{LogLine, RuntimeInfo};
use crate::state::AppState;
use std::path::Path;
use tauri::State;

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
    state.runtime.stop(&id).await
}

#[tauri::command]
pub async fn restart_project(state: State<'_, AppState>, id: String) -> Result<()> {
    let p = project_of(&state, &id)?;
    state.runtime.restart(&p).await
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

#[allow(dead_code)]
fn _kind_is_static(p: &Project) -> bool {
    p.kind == ProjectKind::Static
}
