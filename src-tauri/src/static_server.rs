//! Embedded static file server (axum), bound to 127.0.0.1 by default or 0.0.0.0 when LAN access is enabled.

use crate::error::{AppError, Result};
use axum::http::{header, HeaderValue};
use axum::response::Response;
use axum::Router;
use std::net::SocketAddr;
use std::path::PathBuf;
use tower_http::services::ServeDir;

pub type ServerHandle = tauri::async_runtime::JoinHandle<()>;

/// Bind synchronously (so port conflicts are reported immediately), then serve in the background.
/// Aborting the returned handle drops the listener and frees the port.
pub fn start(dir: PathBuf, port: u16, lan_access: bool) -> Result<ServerHandle> {
    if !dir.is_dir() {
        return Err(AppError::msg(format!("Folder does not exist: {}", dir.display())));
    }
    let ip = if lan_access { [0, 0, 0, 0] } else { [127, 0, 0, 1] };
    let addr = SocketAddr::from((ip, port));
    let std_listener =
        std::net::TcpListener::bind(addr).map_err(|e| AppError::msg(format!("Cannot bind {addr}: {e}")))?;
    std_listener.set_nonblocking(true)?;

    let root = std::sync::Arc::new(dir.canonicalize()?);
    let app = Router::new()
        .fallback_service(ServeDir::new(dir).append_index_html_on_directories(true))
        .layer(axum::middleware::from_fn(
            move |req: axum::extract::Request, next: axum::middleware::Next| {
                let root = root.clone();
                async move {
                    let uri = req.uri().path().to_owned();
                    if !tokio::task::spawn_blocking(move || public_path(&root, &uri))
                        .await
                        .unwrap_or(false)
                    {
                        return axum::response::IntoResponse::into_response(axum::http::StatusCode::NOT_FOUND);
                    }
                    next.run(req).await
                }
            },
        ))
        .layer(axum::middleware::map_response(|mut r: Response| async move {
            r.headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            r
        }));

    Ok(tauri::async_runtime::spawn(async move {
        if let Ok(l) = tokio::net::TcpListener::from_std(std_listener) {
            let _ = axum::serve(l, app).await;
        }
    }))
}

pub fn safe_file(path: &std::path::Path) -> bool {
    let Ok(meta) = path.symlink_metadata() else {
        return false;
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & (0x400 | 0x2 | 0x4) != 0 {
            return false;
        }
    }
    !meta.is_symlink()
}
fn public_path(root: &std::path::Path, uri: &str) -> bool {
    let Ok(path) = percent_encoding::percent_decode_str(uri).decode_utf8() else {
        return false;
    };
    let mut file = root.to_path_buf();
    for segment in path.split('/').filter(|s| !s.is_empty()) {
        let lower = segment.to_ascii_lowercase();
        if lower.starts_with('.')
            || lower.ends_with([' ', '.', '~'])
            || lower.contains(['\\', ':', '\0', '%', '?', '#'])
            || matches!(
                lower.as_str(),
                "id_rsa" | "id_ed25519" | "credentials" | "portdock.json" | "node_modules" | "web.config"
            )
            || [
                ".pem", ".key", ".pfx", ".p12", ".bak", ".env", ".sql", ".db", ".sqlite", ".log", ".old",
            ]
            .iter()
            .any(|ext| lower.ends_with(ext))
        {
            return false;
        }
        file.push(segment);
        if !safe_file(&file) {
            return false;
        }
    }
    if file.is_dir() {
        file.push("index.html")
    }
    safe_file(&file) && file.is_file() && file.canonicalize().is_ok_and(|p| p.starts_with(root))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn private_files_stay_private() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let dir = dir.canonicalize().unwrap();
        for name in [
            "index.html",
            ".env",
            "private.key",
            "dump.bak",
            "portdock.json",
            "ok file.js",
        ] {
            std::fs::write(dir.join(name), "x").unwrap();
        }
        for p in [
            "/.env",
            "/%2eENV",
            "/private.key",
            "/dump.bak",
            "/portdock.json",
            "/../index.html",
            "/index.html%3a%3a$DATA",
        ] {
            assert!(!public_path(&dir, p), "{p}")
        }
        assert!(public_path(&dir, "/"));
        assert!(public_path(&dir, "/ok%20file.js"));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
