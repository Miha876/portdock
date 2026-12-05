use crate::config::{Stack, StackDraft};
use crate::error::{AppError, Result};
use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub fn list_stacks(state: State<'_, AppState>) -> Vec<Stack> {
    state.store.stacks()
}

#[tauri::command]
pub fn add_stack(state: State<'_, AppState>, draft: StackDraft) -> Result<Stack> {
    state.store.add_stack(draft)
}

#[tauri::command]
pub fn update_stack(state: State<'_, AppState>, stack: Stack) -> Result<Stack> {
    state.store.update_stack(stack)
}

#[tauri::command]
pub fn delete_stack(state: State<'_, AppState>, id: String) -> Result<()> {
    state.store.delete_stack(&id)
}

#[tauri::command]
pub async fn start_stack(state: State<'_, AppState>, id: String) -> Result<()> {
    let stack = state.store.get_stack(&id)?;
    let mut errors = Vec::new();
    for pid in &stack.project_ids {
        if state.runtime.is_active(pid) {
            continue;
        }
        match state.store.get(pid) {
            Ok(project) => {
                if let Err(e) = state.runtime.start(&project).await {
                    errors.push(format!("{}: {e}", project.name));
                }
            }
            Err(_) => {}
        }
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(AppError::msg(errors.join("; ")))
    }
}

#[tauri::command]
pub async fn stop_stack(state: State<'_, AppState>, id: String) -> Result<()> {
    let stack = state.store.get_stack(&id)?;
    let mut errors = Vec::new();
    for pid in &stack.project_ids {
        if !state.runtime.is_active(pid) {
            continue;
        }
        if let Err(e) = state.runtime.stop(pid).await {
            errors.push(e.to_string());
        }
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(AppError::msg(errors.join("; ")))
    }
}
