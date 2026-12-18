use crate::config::{Stack, StackDraft};
use crate::error::{AppError, Result};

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

#[cfg(test)]
async fn wait_until_port_ready(runtime: &Runtime, project_id: &str, port: u16, timeout: Duration) -> bool {
    ready(runtime, project_id, port, "http", timeout).await
}
async fn ready(rt: &Runtime, id: &str, port: u16, check: &str, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    let client = match reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_millis(900))
        .build()
    {
        Ok(c) => c,
        Err(_) => return false,
    };
    while Instant::now() < deadline && rt.is_active(id) {
        match check {
            "process" => return true,
            "tcp" => {
                if tcp_port_open(port).await {
                    return true;
                }
            }
            _ => {
                let path = if check == "http" || check.is_empty() {
                    "/"
                } else {
                    check
                };
                if !path.starts_with('/') || path.starts_with("//") || path.contains('\\') {
                    return false;
                }
                for host in ["127.0.0.1", "[::1]"] {
                    if let Ok(resp) = client.get(format!("http://{host}:{port}{path}")).send().await {
                        if resp.status().is_success() || (check == "http" && resp.status().is_redirection()) {
                            return rt.is_active(id);
                        }
                    }
                }
            }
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
    run_stack(&state, &id).await
}
pub async fn run_stack(state: &AppState, id: &str) -> Result<()> {
    let stack = state.store.get_stack(id)?;
    let mut errors = Vec::new();
    let mut launched: Vec<String> = Vec::new();
    let projects = stack
        .project_ids
        .iter()
        .map(|id| state.store.get(id))
        .collect::<Result<Vec<_>>>()?;
    for (i, p) in projects.iter().enumerate() {
        let result = async {
            if !state.runtime.is_active(&p.id) {
                state.runtime.start(p).await?;
                launched.push(p.id.clone());
            }
            if stack.sequential && (i + 1 < projects.len() || stack.checks.contains_key(&p.id)) {
                let check = stack.checks.get(&p.id).map(String::as_str).unwrap_or("http");
                if !ready(&state.runtime, &p.id, p.port, check, SEQUENTIAL_READY_TIMEOUT).await {
                    return Err(AppError::msg(format!("Readiness failed ({check}, port {})", p.port)));
                }
            }
            Ok(())
        }
        .await;
        if let Err(e) = result {
            errors.push(format!("{}: {e}", p.name));
            if stack.sequential && stack.failure != "continue" {
                if stack.failure == "rollback" {
                    for id in launched.iter().rev() {
                        if let Err(e) = state.runtime.stop(id).await {
                            errors.push(e.to_string())
                        }
                    }
                }
                break;
            }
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
    for pid in stack.project_ids.iter().rev() {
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
        assert!(!ready(&rt, &p.id, port, "/missing", Duration::from_millis(450)).await);
        assert!(ready(&rt, &p.id, port, "tcp", Duration::from_secs(1)).await);
        rt.stop(&p.id).await.unwrap();
    }
}
