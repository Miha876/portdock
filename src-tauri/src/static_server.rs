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
    let std_listener = std::net::TcpListener::bind(addr)
        .map_err(|e| AppError::msg(format!("Cannot bind {addr}: {e}")))?;
    std_listener.set_nonblocking(true)?;

    let app = Router::new()
        .fallback_service(ServeDir::new(dir).append_index_html_on_directories(true))
        .layer(axum::middleware::map_response(|mut r: Response| async move {
            r.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            r
        }));

    Ok(tauri::async_runtime::spawn(async move {
        if let Ok(l) = tokio::net::TcpListener::from_std(std_listener) {
            let _ = axum::serve(l, app).await;
        }
    }))
}
