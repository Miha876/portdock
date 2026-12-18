use crate::{
    error::{AppError, Result},
    state::AppState,
};
use tauri::Manager;
pub fn dispatch(app: &tauri::AppHandle, args: &[String]) -> bool {
    let Some(i) = args.iter().position(|a| a == "--pd-cli") else {
        return false;
    };
    let Some(token) = args.get(i + 1).and_then(|s| uuid::Uuid::parse_str(s).ok()) else {
        return false;
    };
    let Some(home) = app.path().app_data_dir().ok() else {
        return false;
    };
    let marker = home.join("cli").join(format!("{token}.request"));
    if std::fs::remove_file(marker).is_err() {
        return false;
    }
    let args = args[i + 2..].to_vec();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        let result = run(&state, args).await.unwrap_or_else(|e| format!("ERROR: {e}"));
        let dir = home.join("cli");
        if !dir.is_dir() {
            return;
        }
        let tmp = dir.join(format!("{token}.tmp"));
        if std::fs::write(&tmp, result).is_ok() {
            let _ = std::fs::rename(tmp, dir.join(token.to_string()));
        }
    });
    true
}
async fn run(st: &AppState, args: Vec<String>) -> Result<String> {
    let cmd = args.first().map(String::as_str).unwrap_or("");
    let name = args.get(1).map(String::as_str).unwrap_or("");
    let projects = st.store.projects();
    match cmd {
        "list" => {
            return Ok(projects
                .iter()
                .map(|p| {
                    format!(
                        "{}  :{}  {}  {}",
                        p.id,
                        p.port,
                        if st.runtime.is_active(&p.id) { "on" } else { "off" },
                        p.name
                    )
                })
                .collect::<Vec<_>>()
                .join("\n"))
        }
        "ports" => {
            return Ok(st
                .radar
                .scan()
                .await?
                .iter()
                .map(|p| format!("{}:{}  {}  {}", p.address, p.port, p.pid, p.process_name))
                .collect::<Vec<_>>()
                .join("\n"))
        }
        "stop-all" => {
            st.tunnels.stop_all_blocking();
            st.runtime.stop_all_blocking();
        }
        "stack" => {
            let target = args.get(2).ok_or_else(|| AppError::msg("Missing stack"))?;
            let stacks = st
                .store
                .stacks()
                .into_iter()
                .filter(|s| s.id == *target || s.name == *target)
                .collect::<Vec<_>>();
            if stacks.len() != 1 {
                return Err(AppError::msg("Specify a unique stack name or ID"));
            }
            match name {
                "start" => crate::commands::stacks::run_stack(st, &stacks[0].id).await?,
                "stop" => {
                    for id in stacks[0].project_ids.iter().rev() {
                        if st.runtime.is_active(id) {
                            st.runtime.stop(id).await?
                        }
                    }
                }
                _ => return Err(AppError::msg("stack start|stop NAME")),
            }
        }
        _ => {
            let matches = projects
                .iter()
                .filter(|p| p.name == name || p.id == name)
                .collect::<Vec<_>>();
            if matches.len() != 1 {
                return Err(AppError::msg("Specify a unique project name or ID"));
            }
            let p = matches[0];
            match cmd {
                "start" => st.runtime.start(p).await?,
                "stop" => st.runtime.stop(&p.id).await?,
                "restart" => st.runtime.restart(p).await?,
                "logs" => {
                    return Ok(st
                        .runtime
                        .logs(&p.id)
                        .iter()
                        .map(|l| format!("{} {} {}", l.ts, l.stream, l.text))
                        .collect::<Vec<_>>()
                        .join("\n"))
                }
                _ => return Err(AppError::msg("Unknown operation")),
            }
        }
    }
    Ok("OK".into())
}
