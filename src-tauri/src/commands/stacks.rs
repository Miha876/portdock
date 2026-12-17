use crate::config::{Stack, StackDraft};
use crate::error::{AppError, Result};
use crate::radar::probe;
use crate::runtime::Runtime;
use crate::state::AppState;
use std::time::{Duration, Instant};
use tauri::State;
use tokio::net::TcpStream;

const SEQUENTIAL_READY_TIMEOUT: Duration = Duration::from_secs(25);
const READY_POLL_INTERVAL: Duration = Duration::from_millis(250);
const TCP_PROBE_TIMEOUT: Duration = Duration::from_millis(300);

async fn tcp_port_open(port: u16) -> bool {
    let v4 = tokio::time::timeout(TCP_PROBE_TIMEOUT, TcpStream::connect(("127.0.0.1", port))).await;
    if matches!(v4, Ok(Ok(_))) {
        return true;
    }
    let v6 = tokio::time::timeout(TCP_PROBE_TIMEOUT, TcpStream::connect(("::1", port))).await;
    matches!(v6, Ok(Ok(_)))
}

/// Wait until a running project's port answers over HTTP (preferred) or accepts TCP connections,
/// exiting early if the process stops or `timeout` elapses.
pub async fn wait_until_port_ready(
    runtime: &Runtime,
    project_id: &str,
    port: u16,
    timeout: Duration,
) -> bool {
    let deadline = Instant::now() + timeout;
    let mut tcp_open_streak: u8 = 0;

    while Instant::now() < deadline {
        if !runtime.is_active(project_id) {
            return false;
        }
        if probe::probe("127.0.0.1", port).await.is_some()
            || probe::probe("[::1]", port).await.is_some()
        {
            return true;
        }
        if tcp_port_open(port).await {
            tcp_open_streak = tcp_open_streak.saturating_add(1);
            // Allow non-HTTP TCP services (e.g. databases/proxies) once the port stays open.
            if tcp_open_streak >= 3 {
                return true;
            }
        } else {
            tcp_open_streak = 0;
        }
        tokio::time::sleep(READY_POLL_INTERVAL).await;
    }
    false
}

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
    let projects: Vec<_> = stack
        .project_ids
        .iter()
        .filter_map(|pid| state.store.get(pid).ok())
        .collect();

    for (idx, project) in projects.iter().enumerate() {
        let is_last = idx + 1 == projects.len();
        let active_or_started = if state.runtime.is_active(&project.id) {
            true
        } else {
            match state.runtime.start(project).await {
                Ok(()) => true,
                Err(e) => {
                    errors.push(format!("{}: {e}", project.name));
                    false
                }
            }
        };

        if stack.sequential && !is_last && active_or_started {
            let _ = wait_until_port_ready(
                &state.runtime,
                &project.id,
                project.port,
                SEQUENTIAL_READY_TIMEOUT,
            )
            .await;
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{Project, ProjectKind};
    use crate::sys::SharedSys;
    use std::collections::BTreeMap;
    use std::sync::Arc;

    fn make_runtime() -> Arc<Runtime> {
        Runtime::new(Arc::new(|_, _| {}), Arc::new(SharedSys::new()))
    }

    fn free_port() -> u16 {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        l.local_addr().unwrap().port()
    }

    #[tokio::test]
    async fn wait_until_port_ready_returns_false_when_project_inactive() {
        let rt = make_runtime();
        let port = free_port();
        let ok = wait_until_port_ready(&rt, "missing", port, Duration::from_secs(2)).await;
        assert!(!ok);
    }

    #[tokio::test]
    async fn wait_until_port_ready_succeeds_for_static_http_project() {
        let rt = make_runtime();
        let dir = std::env::temp_dir().join(format!("portdock-stack-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("index.html"), "<title>Ready</title>").unwrap();
        let port = free_port();
        let p = Project {
            id: uuid::Uuid::new_v4().to_string(),
            name: "api".into(),
            path: dir.to_string_lossy().into(),
            kind: ProjectKind::Static,
            command: None,
            port,
            env: BTreeMap::new(),
            port_env_var: "PORT".into(),
            auto_start: false,
            pinned: false,
            lan_access: false,
            created_at: 0,
        };
        rt.start(&p).await.unwrap();
        let ok = wait_until_port_ready(&rt, &p.id, port, Duration::from_secs(5)).await;
        assert!(ok, "HTTP server should become ready");
        rt.stop(&p.id).await.unwrap();
    }
}
