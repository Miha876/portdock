use crate::config::{Project, ProjectDraft, ProjectKind, Settings};
use crate::detect::{self, StackDetection};
use crate::error::{AppError, Result};
use crate::platform;
use crate::state::AppState;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;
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
pub fn toggle_project_pin(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Project> {
    let p = state.store.toggle_pin(&id)?;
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

fn normalize_path(path: &Path) -> PathBuf {
    let raw = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let cleaned = strip_windows_verbatim(raw);
    let mut out = PathBuf::new();
    for comp in cleaned.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn strip_windows_verbatim(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(s) = path.to_str() {
            if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
                return PathBuf::from(format!(r"\\{rest}"));
            }
            if let Some(rest) = s.strip_prefix(r"\\?\") {
                return PathBuf::from(rest);
            }
        }
    }
    path
}

fn path_key(path: &Path) -> String {
    let s = path.to_string_lossy();
    #[cfg(windows)]
    {
        s.replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        s.trim_end_matches('/').to_string()
    }
}

fn same_path(a: &Path, b: &Path) -> bool {
    path_key(a) == path_key(b)
}

fn is_same_or_ancestor(ancestor: &Path, target: &Path) -> bool {
    let a = path_key(ancestor);
    let t = path_key(target);
    if a.is_empty() || t.is_empty() {
        return false;
    }
    if a == t {
        return true;
    }
    let sep = if cfg!(windows) { '\\' } else { '/' };
    t.starts_with(&a) && t.as_bytes().get(a.len()) == Some(&(sep as u8))
}

/// Ensures a project folder is safe to move to the system Recycle Bin.
pub fn validate_safe_delete_path(path: &Path) -> Result<()> {
    if path.as_os_str().is_empty() {
        return Err(AppError::msg("Refusing to delete an empty path"));
    }

    let norm = normalize_path(path);
    if !norm.is_absolute() {
        return Err(AppError::msg("Refusing to delete a relative path"));
    }
    if norm.parent().is_none() {
        return Err(AppError::msg(format!(
            "Refusing to delete a drive or filesystem root: {}",
            norm.display()
        )));
    }

    // Refuse critical top-level system directories on any drive (e.g. C:\Windows, C:\Users, C:\Program Files).
    if norm.parent().is_some_and(|p| p.parent().is_none()) {
        if let Some(name) = norm.file_name().and_then(|n| n.to_str()) {
            const PROTECTED_TOP_LEVEL: &[&str] = &[
                "windows",
                "program files",
                "program files (x86)",
                "programdata",
                "users",
            ];
            if PROTECTED_TOP_LEVEL.iter().any(|&p| name.eq_ignore_ascii_case(p)) {
                return Err(AppError::msg(format!(
                    "Refusing to delete system directory: {}",
                    norm.display()
                )));
            }
        }
    }

    // Refuse SystemRoot / WINDIR and anything inside it.
    for env_key in ["SystemRoot", "WINDIR"] {
        if let Some(val) = std::env::var_os(env_key) {
            let sys_dir = normalize_path(Path::new(&val));
            if is_same_or_ancestor(&sys_dir, &norm) {
                return Err(AppError::msg(format!(
                    "Refusing to delete system directory: {}",
                    norm.display()
                )));
            }
        }
    }

    // Refuse %USERPROFILE% / $HOME and its standard top-level folders (Desktop, Documents, Downloads).
    let home_dir = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(|v| normalize_path(Path::new(&v)));
    if let Some(home) = home_dir {
        if same_path(&norm, &home) {
            return Err(AppError::msg(format!(
                "Refusing to delete user home directory: {}",
                norm.display()
            )));
        }
        for sub in ["Desktop", "Documents", "Downloads"] {
            if same_path(&norm, &home.join(sub)) {
                return Err(AppError::msg(format!(
                    "Refusing to delete protected user folder: {}",
                    norm.display()
                )));
            }
        }
    }

    // Refuse the directory containing the PortDock executable (or any parent of it).
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            let exe_dir = normalize_path(exe_dir);
            if is_same_or_ancestor(&norm, &exe_dir) {
                return Err(AppError::msg(format!(
                    "Refusing to delete the PortDock application directory: {}",
                    norm.display()
                )));
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn delete_project_from_disk(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<()> {
    let project = state.store.get(&id)?;
    let path = PathBuf::from(&project.path);
    validate_safe_delete_path(&path)?;

    state.runtime.stop(&id).await?;
    // Give Windows a brief moment to release open handles from the stopped process tree.
    tokio::time::sleep(Duration::from_millis(300)).await;

    if path.exists() {
        let path_for_trash = path.clone();
        tokio::task::spawn_blocking(move || trash::delete(&path_for_trash))
            .await
            .map_err(|e| AppError::msg(format!("Failed to move folder to Recycle Bin: {e}")))?
            .map_err(|e| AppError::msg(format!("Failed to move folder to Recycle Bin: {e}")))?;
    }

    state.store.delete(&id)?;
    state.thumbs.remove(&id);
    state.runtime.clear_logs(&id);
    crate::tray::refresh(&app);
    Ok(())
}

/// First port >= `from` that nobody listens on and no saved project claims.
pub fn find_free_port(state: &AppState, from: u16) -> Result<u16> {
    let busy: std::collections::HashSet<u16> = platform::listeners()
        .unwrap_or_default()
        .into_iter()
        .map(|l| l.port)
        .collect();
    let claimed: std::collections::HashSet<u16> = state.store.projects().iter().map(|p| p.port).collect();
    (from.max(1024)..=from.saturating_add(500).max(1524))
        .find(|p| {
            !busy.contains(p) && !claimed.contains(p) && std::net::TcpListener::bind(("127.0.0.1", *p)).is_ok()
        })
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
    let prev = state.store.settings();
    if settings.launch_at_startup != prev.launch_at_startup || settings.launch_at_startup {
        platform::set_launch_at_startup(settings.launch_at_startup)?;
    }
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
        command: if d.kind == ProjectKind::Static {
            None
        } else {
            d.suggested_command
        },
        port,
        env: Default::default(),
        port_env_var: d.port_env_var,
        auto_start: false,
        pinned: false,
        lan_access: false,
    }
}

#[cfg(test)]
mod tests {
    use super::validate_safe_delete_path;
    use std::path::{Path, PathBuf};

    #[test]
    fn rejects_drive_and_filesystem_roots() {
        #[cfg(windows)]
        {
            assert!(validate_safe_delete_path(Path::new(r"C:\")).is_err());
            assert!(validate_safe_delete_path(Path::new(r"D:\")).is_err());
        }
        #[cfg(not(windows))]
        {
            assert!(validate_safe_delete_path(Path::new("/")).is_err());
        }
    }

    #[test]
    fn rejects_system_directories() {
        #[cfg(windows)]
        {
            for p in [
                r"C:\Windows",
                r"C:\Windows\System32",
                r"C:\Program Files",
                r"C:\Program Files (x86)",
                r"C:\ProgramData",
                r"C:\Users",
            ] {
                assert!(
                    validate_safe_delete_path(Path::new(p)).is_err(),
                    "expected system directory {p} to be rejected"
                );
            }
        }
    }

    #[test]
    fn rejects_user_profile_and_standard_folders() {
        let home = std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .map(PathBuf::from)
            .expect("USERPROFILE or HOME must be set");

        assert!(validate_safe_delete_path(&home).is_err());
        for sub in ["Desktop", "Documents", "Downloads"] {
            let folder = home.join(sub);
            assert!(
                validate_safe_delete_path(&folder).is_err(),
                "expected {} to be rejected",
                folder.display()
            );
        }
    }

    #[test]
    fn rejects_current_executable_directory() {
        let exe = std::env::current_exe().expect("current_exe");
        let exe_dir = exe.parent().expect("exe parent");
        assert!(validate_safe_delete_path(exe_dir).is_err());
    }

    #[test]
    fn allows_regular_project_folder_in_temp_dir() {
        let dir = std::env::temp_dir().join(format!("portdock-safe-delete-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("create temp project dir");
        let res = validate_safe_delete_path(&dir);
        let _ = std::fs::remove_dir_all(&dir);
        assert!(res.is_ok(), "expected temp project dir to be allowed, got: {res:?}");
    }
}
