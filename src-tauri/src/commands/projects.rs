use crate::config::{Project, ProjectDraft, ProjectKind, Settings};
use crate::detect::{self, StackDetection};
use crate::error::{AppError, Result};
use crate::platform;
use crate::state::AppState;
use std::path::Path;
use tauri::{AppHandle, State};

#[tauri::command]
pub fn list_projects(state: State<'_, AppState>) -> Vec<Project> {
    state.store.projects()
}

#[tauri::command]
pub fn detect_project(path: String) -> Result<StackDetection> {
    let p = Path::new(&path);
    if !p.is_dir() {
        return Err(AppError::msg(format!("Not a folder: {path}")));
    }
    Ok(detect::detect(p))
}

#[tauri::command]
pub fn node_command_for_script(path: String, script: String) -> String {
    detect::node_command_for_script(Path::new(&path), &script)
}

#[tauri::command]
pub fn add_project(app: AppHandle, state: State<'_, AppState>, draft: ProjectDraft) -> Result<Project> {
    let p = state.store.add(draft)?;
    crate::tray::refresh(&app);
    Ok(p)
}

#[tauri::command]
pub fn update_project(app: AppHandle, state: State<'_, AppState>, project: Project) -> Result<Project> {
    let p = state.store.update(project)?;
    crate::tray::refresh(&app);
    Ok(p)
}

#[tauri::command]
pub async fn delete_project(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<()> {
    state.runtime.stop(&id).await?;
    state.store.delete(&id)?;
    state.thumbs.remove(&id);
    state.runtime.clear_logs(&id);
    crate::tray::refresh(&app);
    Ok(())
}

/// First port >= `from` that nobody listens on and no saved project claims.
pub fn find_free_port(state: &AppState, from: u16) -> Result<u16> {
    let busy: std::collections::HashSet<u16> = platform::listeners()?.into_iter().map(|l| l.port).collect();
    let claimed: std::collections::HashSet<u16> = state.store.projects().iter().map(|p| p.port).collect();
    (from.max(1024)..=from.saturating_add(500).max(1524))
        .find(|p| !busy.contains(p) && !claimed.contains(p))
        .ok_or_else(|| AppError::msg("No free port found near the requested one"))
}

#[tauri::command]
pub fn suggest_free_port(state: State<'_, AppState>, from: u16) -> Result<u16> {
    find_free_port(&state, from)
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Settings {
    state.store.settings()
}

#[tauri::command]
pub fn set_settings(app: AppHandle, state: State<'_, AppState>, settings: Settings) -> Result<Settings> {
    let saved = state.store.set_settings(settings)?;
    crate::tray::refresh(&app);
    Ok(saved)
}

/// Used by radar import; kept here so project construction lives in one place.
pub fn draft_from_detection(path: String, d: StackDetection, port: u16, name: Option<String>) -> ProjectDraft {
    ProjectDraft {
        name: name.unwrap_or(d.name),
        path,
        kind: d.kind,
        command: if d.kind == ProjectKind::Static { None } else { d.suggested_command },
        port,
        env: Default::default(),
        port_env_var: d.port_env_var,
        auto_start: false,
    }
}


