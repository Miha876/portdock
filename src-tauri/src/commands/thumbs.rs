use crate::error::{AppError, Result};
use crate::state::AppState;
use crate::thumbs::ThumbInfo;
use tauri::State;

#[tauri::command]
pub fn list_thumbnails(state: State<'_, AppState>) -> Vec<ThumbInfo> {
    state.thumbs.all()
}

#[tauri::command]
pub async fn refresh_thumbnail(state: State<'_, AppState>, id: String) -> Result<ThumbInfo> {
    let p = state.store.get(&id)?;
    let external = state.radar.latest().iter().any(|e| e.port == p.port);
    if !state.runtime.is_active(&id) && !external {
        return Err(AppError::msg("Start the project first, then refresh its preview."));
    }
    state.thumbs.capture(&id, p.port).await
}
