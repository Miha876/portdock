use crate::error::{AppError, Result};
use crate::state::AppState;
use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use tauri::State;

const MAX_ENV_BYTES: u64 = 512 * 1024; // 512 KiB safety cap

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EnvFileData {
    pub exists: bool,
    pub path: String,
    pub content: String,
}

/// Validate that `file_name` is a single safe `.env*` filename inside `project_dir`
/// with no path traversal, separators, or symlinks escaping the project root.
fn resolve_env_path(project_dir: &Path, file_name: &str) -> Result<PathBuf> {
    let trimmed = file_name.trim();
    if trimmed.is_empty()
        || trimmed.contains('\0')
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed == "."
        || trimmed == ".."
    {
        return Err(AppError::msg("Invalid .env file name"));
    }

    // Only allow `.env` or `.env.<suffix>` (single normal path component).
    if trimmed != ".env" && !trimmed.starts_with(".env.") {
        return Err(AppError::msg("Only .env files can be accessed"));
    }

    let rel = Path::new(trimmed);
    let mut comps = rel.components();
    match (comps.next(), comps.next()) {
        (Some(Component::Normal(_)), None) => {}
        _ => return Err(AppError::msg("Invalid .env file path")),
    }

    let canonical_root = std::fs::canonicalize(project_dir)
        .map_err(|_| AppError::msg("Project folder does not exist"))?;
    if !canonical_root.is_dir() {
        return Err(AppError::msg("Project path is not a directory"));
    }

    let target = canonical_root.join(trimmed);

    // If the file already exists, verify it is a regular file and (even if symlinked) stays inside project root.
    if let Ok(meta) = std::fs::symlink_metadata(&target) {
        if meta.file_type().is_symlink() {
            let resolved = std::fs::canonicalize(&target)
                .map_err(|_| AppError::msg("Cannot resolve .env symlink"))?;
            if !resolved.starts_with(&canonical_root) || resolved.parent() != Some(canonical_root.as_path()) {
                return Err(AppError::msg("Refusing to access .env outside project folder"));
            }
            if !resolved.is_file() {
                return Err(AppError::msg(".env target is not a regular file"));
            }
            return Ok(resolved);
        }
        if !meta.is_file() {
            return Err(AppError::msg(".env path is not a regular file"));
        }
    }

    if target.parent() != Some(canonical_root.as_path()) {
        return Err(AppError::msg("Refusing to access .env outside project folder"));
    }

    Ok(target)
}

fn read_env_from_dir(project_dir: &Path, file_name: &str) -> Result<EnvFileData> {
    let target = resolve_env_path(project_dir, file_name)?;
    let display_path = strip_windows_verbatim(&target);

    if !target.exists() {
        return Ok(EnvFileData {
            exists: false,
            path: display_path,
            content: String::new(),
        });
    }

    let meta = std::fs::metadata(&target)?;
    if meta.len() > MAX_ENV_BYTES {
        return Err(AppError::msg(".env file is too large to edit (> 512 KB)"));
    }

    let bytes = std::fs::read(&target)?;
    let content = String::from_utf8(bytes)
        .map_err(|_| AppError::msg(".env file is not valid UTF-8"))?;

    Ok(EnvFileData {
        exists: true,
        path: display_path,
        content,
    })
}

fn write_env_to_dir(project_dir: &Path, file_name: &str, content: &str) -> Result<EnvFileData> {
    if content.len() as u64 > MAX_ENV_BYTES {
        return Err(AppError::msg(".env content exceeds 512 KB limit"));
    }
    let target = resolve_env_path(project_dir, file_name)?;
    std::fs::write(&target, content.as_bytes())?;
    Ok(EnvFileData {
        exists: true,
        path: strip_windows_verbatim(&target),
        content: content.to_string(),
    })
}

fn strip_windows_verbatim(path: &Path) -> String {
    let s = path.to_string_lossy();
    #[cfg(windows)]
    {
        if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{rest}");
        }
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            return rest.to_string();
        }
    }
    s.into_owned()
}

#[tauri::command]
pub fn read_project_env(state: State<'_, AppState>, id: String) -> Result<EnvFileData> {
    let project = state.store.get(&id)?;
    read_env_from_dir(Path::new(&project.path), ".env")
}

#[tauri::command]
pub fn write_project_env(
    state: State<'_, AppState>,
    id: String,
    content: String,
) -> Result<EnvFileData> {
    let project = state.store.get(&id)?;
    write_env_to_dir(Path::new(&project.path), ".env", &content)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("portdock_env_test_{}_{}", label, uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn read_missing_env_returns_exists_false() {
        let dir = temp_dir("missing");
        let data = read_env_from_dir(&dir, ".env").unwrap();
        assert!(!data.exists);
        assert!(data.content.is_empty());
        assert!(data.path.ends_with(".env"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_and_read_env_roundtrip() {
        let dir = temp_dir("roundtrip");
        let body = "# Database\nDATABASE_URL=postgres://localhost/app\nAPI_KEY=secret123\n";
        let written = write_env_to_dir(&dir, ".env", body).unwrap();
        assert!(written.exists);
        assert_eq!(written.content, body);

        let read_back = read_env_from_dir(&dir, ".env").unwrap();
        assert!(read_back.exists);
        assert_eq!(read_back.content, body);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_path_traversal_and_non_env_files() {
        let dir = temp_dir("traversal");
        for bad in [
            "../.env",
            "..\\.env",
            "sub/.env",
            "sub\\.env",
            "..",
            ".",
            "",
            "secret.txt",
            ".env\0.txt",
            "C:\\Windows\\win.ini",
            "/etc/passwd",
        ] {
            assert!(
                resolve_env_path(&dir, bad).is_err(),
                "expected error for path {bad:?}"
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_directory_named_dot_env() {
        let dir = temp_dir("isdir");
        std::fs::create_dir(dir.join(".env")).unwrap();
        assert!(read_env_from_dir(&dir, ".env").is_err());
        assert!(write_env_to_dir(&dir, ".env", "A=1").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
