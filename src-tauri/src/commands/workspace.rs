use crate::{
    config::{ProjectDraft, Stack},
    detect,
    error::{AppError, Result},
    state::AppState,
    static_server::safe_file,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, State};
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    draft: ProjectDraft,
    check: String,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    services: Vec<Candidate>,
    stack: Option<String>,
    truncated: bool,
}
#[derive(Deserialize)]
struct Manifest {
    name: String,
    services: Vec<Service>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Service {
    name: String,
    cwd: String,
    command: Option<String>,
    port: u16,
    #[serde(default)]
    depends_on: Vec<String>,
    healthcheck: Option<String>,
}

fn absolute(p: &Path) -> Result<PathBuf> {
    if !p.is_dir() {
        return Err(AppError::msg("Missing project directory"));
    }
    Ok(p.canonicalize()?)
}
fn config(dir: &Path) -> Result<Plan> {
    let path = dir.join("portdock.json");
    if !safe_file(&path) || path.metadata()?.len() > 262144 {
        return Err(AppError::msg("Invalid portdock.json"));
    }
    let m: Manifest = serde_json::from_slice(&std::fs::read(path)?)?;
    if m.services.is_empty() || m.services.len() > 100 {
        return Err(AppError::msg("Expected 1–100 services"));
    }
    let root = absolute(dir)?;
    let mut pending = m.services;
    let mut done = HashSet::new();
    let mut services = vec![];
    while !pending.is_empty() {
        let idx = pending
            .iter()
            .position(|s| s.depends_on.iter().all(|n| done.contains(n)))
            .ok_or_else(|| AppError::msg("Missing dependency or cycle"))?;
        let s = pending.remove(idx);
        if !done.insert(s.name.clone())
            || s.port == 0
            || s.cwd.contains(':')
            || Path::new(&s.cwd)
                .components()
                .any(|c| !matches!(c, std::path::Component::Normal(_) | std::path::Component::CurDir))
        {
            return Err(AppError::msg("Invalid service, duplicate name or path"));
        }
        let local = dir.join(s.cwd);
        if !absolute(&local)?.starts_with(&root) {
            return Err(AppError::msg("Project outside workspace"));
        }
        let mut draft = super::projects::draft_from_detection(
            local.to_string_lossy().to_string(),
            detect::detect(&local),
            s.port,
            Some(s.name),
        );
        if let Some(cmd) = s.command {
            draft.command = Some(cmd);
            draft.kind = crate::config::ProjectKind::Custom;
        }
        services.push(Candidate {
            draft,
            check: s.healthcheck.unwrap_or_else(|| "http".into()),
        });
    }
    Ok(Plan {
        services,
        stack: Some(m.name),
        truncated: false,
    })
}
fn discover(dir: PathBuf, mut ports: HashSet<u16>, known: HashSet<PathBuf>) -> Result<Plan> {
    absolute(&dir)?;
    if dir.join("portdock.json").exists() {
        return config(&dir);
    }
    let mut plan = Plan {
        services: vec![],
        stack: None,
        truncated: false,
    };
    let mut pending = vec![(dir, 0)];
    let mut budget = 12000;
    while let Some((dir, depth)) = pending.pop() {
        if plan.services.len() >= 200 || budget == 0 {
            plan.truncated = true;
            break;
        }
        if !known.contains(&dir.canonicalize()?)
            && [
                "package.json",
                "index.html",
                "main.py",
                "app.py",
                "manage.py",
                "server.py",
                "pyproject.toml",
                "requirements.txt",
            ]
            .iter()
            .any(|p| dir.join(p).is_file())
        {
            let det = detect::detect(&dir);
            let port = (det.suggested_port.max(1024)..=65535)
                .chain(3000..65535)
                .find(|p| !ports.contains(p) && std::net::TcpListener::bind(("127.0.0.1", *p)).is_ok())
                .ok_or_else(|| AppError::msg("No free port"))?;
            ports.insert(port);
            let draft = super::projects::draft_from_detection(dir.to_string_lossy().to_string(), det, port, None);
            plan.services.push(Candidate {
                draft,
                check: "http".into(),
            });
        }
        if depth >= 8 {
            plan.truncated = true;
            continue;
        }
        for e in std::fs::read_dir(&dir)?.flatten() {
            if budget == 0 {
                plan.truncated = true;
                break;
            }
            budget -= 1;
            let name = e.file_name().to_string_lossy().to_ascii_lowercase();
            if name.starts_with('.')
                || matches!(
                    name.as_str(),
                    "node_modules"
                        | "build"
                        | "target"
                        | "dist"
                        | "venv"
                        | "out"
                        | "vendor"
                        | "__pycache__"
                        | "coverage"
                )
            {
                continue;
            }
            if e.file_type().is_ok_and(|t| t.is_dir()) && safe_file(&e.path()) {
                pending.push((e.path(), depth + 1))
            }
        }
    }
    Ok(plan)
}
#[tauri::command]
pub async fn discover_projects(state: State<'_, AppState>, path: String) -> Result<Plan> {
    let projects = state.store.projects();
    tauri::async_runtime::spawn_blocking(move || {
        discover(
            path.into(),
            projects.iter().map(|p| p.port).collect(),
            projects
                .iter()
                .filter_map(|p| Path::new(&p.path).canonicalize().ok())
                .collect(),
        )
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}
#[tauri::command]
pub fn import_plan(app: AppHandle, state: State<'_, AppState>, plan: Plan) -> Result<Option<Stack>> {
    if plan.services.is_empty() || plan.services.len() > 200 {
        return Err(AppError::msg("Invalid service count"));
    }
    let result = state.store.import_batch(
        plan.services.into_iter().map(|s| (s.draft, s.check)).collect(),
        plan.stack,
    )?;
    crate::tray::refresh(&app);
    Ok(result)
}

#[derive(Serialize)]
pub struct Details {
    branch: String,
    changes: usize,
    ahead: usize,
    last: String,
    remote: Option<String>,
    warnings: Vec<String>,
    free: Option<u16>,
}
fn git(dir: &Path, args: &[&str]) -> String {
    let mut cmd = std::process::Command::new("git");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.args([
        "--no-optional-locks",
        "--no-pager",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.hooksPath=NUL",
        "-C",
    ])
    .arg(dir)
    .args(args)
    .env("GIT_TERMINAL_PROMPT", "0")
    .env("GIT_NO_LAZY_FETCH", "1")
    .output()
    .ok()
    .filter(|o| o.status.success())
    .map(|o| String::from_utf8_lossy(&o.stdout).trim_end().to_owned())
    .unwrap_or_default()
}
#[tauri::command]
pub async fn inspect_project(state: State<'_, AppState>, id: String) -> Result<Details> {
    let p = state.store.get(&id)?;
    let active = state.runtime.is_active(&id);
    let used = state.store.projects();
    tauri::async_runtime::spawn_blocking(move || {
        let dir = Path::new(&p.path);
        let mut warnings = vec![];
        if !dir.is_dir() {
            warnings.push("folder".into())
        }
        if p.command.as_deref().unwrap_or("").trim().is_empty() && p.kind != crate::config::ProjectKind::Static {
            warnings.push("command".into())
        }
        if p.kind == crate::config::ProjectKind::Node && !dir.join("node_modules").is_dir() {
            warnings.push("modules".into())
        }
        if p.kind == crate::config::ProjectKind::Python && !dir.join(".venv").is_dir() && !dir.join("venv").is_dir()
        {
            warnings.push("venv".into())
        }
        if dir.join(".env.example").is_file() && !dir.join(".env").exists() {
            warnings.push("env".into())
        }
        let exists = |name: &str| {
            std::env::var_os("PATH").is_some_and(|path| {
                std::env::split_paths(&path)
                    .any(|p| p.join(name).is_file() || p.join(format!("{name}.exe")).is_file())
            })
        };
        if p.kind == crate::config::ProjectKind::Node && !exists("node") {
            warnings.push("node".into())
        }
        if p.kind == crate::config::ProjectKind::Python
            && !exists("python")
            && !exists("python3")
            && !exists("py")
            && !dir.join(".venv/Scripts/python.exe").is_file()
        {
            warnings.push("python".into())
        }
        if let (Some(expected), Some(actual)) = (env_keys(&dir.join(".env.example")), env_keys(&dir.join(".env"))) {
            if !expected.is_subset(&actual) {
                warnings.push("envkeys".into())
            }
        }
        let free = if !active && std::net::TcpListener::bind(("127.0.0.1", p.port)).is_err() {
            warnings.push("busy".into());
            (p.port.saturating_add(1)..=65535).chain(3000..65000).find(|port| {
                !used.iter().any(|x| x.port == *port) && std::net::TcpListener::bind(("127.0.0.1", *port)).is_ok()
            })
        } else {
            None
        };
        let status = git(dir, &["status", "-sb", "--porcelain=v1", "--ignore-submodules=all"]);
        let mut lines = status.lines();
        let first = lines.next().unwrap_or("").trim_start_matches("## ");
        let branch = first.split("...").next().unwrap_or("").to_string();
        let ahead = first
            .split("ahead ")
            .nth(1)
            .and_then(|x| x.split(|c: char| !c.is_ascii_digit()).next()?.parse().ok())
            .unwrap_or(0);
        let last = if status.is_empty() {
            String::new()
        } else {
            git(dir, &["log", "-1", "--format=%h %s"])
        };
        let url = git(dir, &["config", "--get", "remote.origin.url"]);
        let remote = url
            .strip_prefix("https://github.com/")
            .or_else(|| url.strip_prefix("git@github.com:"))
            .map(|x| x.trim_end_matches(".git"))
            .filter(|x| {
                x.split('/').count() == 2
                    && x.split('/').all(|s| {
                        !s.is_empty()
                            && !s.starts_with('.')
                            && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
                    })
            })
            .map(|x| format!("https://github.com/{x}"));
        Details {
            branch,
            changes: lines.count(),
            ahead,
            last,
            remote,
            warnings,
            free,
        }
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn imports_in_order_without_execution() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let file = dir.join("portdock.json");
        std::fs::write(&file,r#"{"name":"test","services":[{"name":"ui","cwd":".","port":3000,"dependsOn":["api"]},{"name":"api","cwd":".","command":"should-never-run","port":8000}]}"#).unwrap();
        let store = crate::config::ConfigStore::load(dir.join("test.json")).unwrap();
        let mut items = config(&dir).unwrap().services;
        items[1].draft.port = items[0].draft.port;
        assert!(store
            .import_batch(items.into_iter().map(|s| (s.draft, s.check)).collect(), None)
            .is_err());
        assert!(store.projects().is_empty());
        let plan = config(&dir).unwrap();
        assert_eq!(plan.services[0].draft.name, "api");
        assert!(!plan.services[0].draft.auto_start);
        for path in ["..", "C:/Windows"] {
            std::fs::write(
                &file,
                format!(r#"{{"name":"test","services":[{{"name":"ui","cwd":"{path}","port":3000}}]}}"#),
            )
            .unwrap();
            assert!(config(&dir).is_err());
        }
        std::fs::write(
            &file,
            r#"{"name":"test","services":[{"name":"ui","cwd":".","port":3000,"dependsOn":["ui"]}]}"#,
        )
        .unwrap();
        assert!(config(&dir).is_err());
        std::fs::remove_file(file).unwrap();
        std::fs::create_dir(dir.join("node_modules")).unwrap();
        for path in ["index.html", "node_modules/index.html"] {
            std::fs::write(dir.join(path), "ok").unwrap()
        }
        assert_eq!(
            discover(dir.clone(), HashSet::new(), HashSet::new())
                .unwrap()
                .services
                .len(),
            1
        );
        std::fs::remove_dir_all(dir).unwrap();
    }
}

fn env_keys(p: &Path) -> Option<HashSet<String>> {
    if !safe_file(p) || !p.is_file() || p.metadata().ok()?.len() > 262144 {
        return None;
    }
    Some(
        std::fs::read_to_string(p)
            .ok()?
            .lines()
            .filter_map(|line| {
                let key = line.trim().trim_start_matches("export ").split_once('=')?.0.trim();
                (!key.is_empty() && key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_'))
                    .then(|| key.to_string())
            })
            .collect(),
    )
}
#[tauri::command]
pub async fn project_branch(state: State<'_, AppState>, id: String) -> Result<String> {
    let p = state.store.get(&id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let git = Path::new(&p.path).join(".git");
        let head = git.join("HEAD");
        if !safe_file(&git)
            || !safe_file(&head)
            || !head.is_file()
            || head.metadata().map_or(true, |m| m.len() > 4096)
        {
            return String::new();
        }
        let value = std::fs::read_to_string(head).unwrap_or_default();
        value
            .trim()
            .strip_prefix("ref: refs/heads/")
            .unwrap_or("")
            .chars()
            .take(64)
            .collect()
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))
}
