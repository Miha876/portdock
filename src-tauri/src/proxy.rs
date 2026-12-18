//! An opt-in, loopback-only reverse proxy. Routes exist only for managed projects.
use crate::{
    error::{AppError, Result},
    state::AppState,
};
use axum::{
    extract::{Request, State},
    http::{header, Method, StatusCode},
    response::{IntoResponse, Response},
    Router,
};
use hyper_util::rt::TokioIo;
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tauri::Manager;
#[derive(Default)]
pub struct Proxy {
    port: Mutex<Option<u16>>,
    routes: Mutex<HashMap<String, String>>,
}
fn slug(name: &str) -> String {
    let value = name
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-")
        .to_lowercase();
    if value.is_empty() {
        "project".into()
    } else {
        value.chars().take(48).collect::<String>().trim_end_matches('-').into()
    }
}
#[tauri::command]
pub async fn project_domain(app: tauri::AppHandle, id: String) -> Result<String> {
    let state = app.state::<AppState>();
    let p = state.store.get(&id)?;
    if !state.runtime.is_active(&id) {
        return Err(AppError::msg("Start the project first"));
    }
    let proxy = &state.proxy;
    let mut port = proxy.port.lock().unwrap();
    if port.is_none() {
        let sock = std::net::TcpListener::bind(("127.0.0.1", 80))
            .or_else(|_| std::net::TcpListener::bind(("127.0.0.1", 17880)))?;
        sock.set_nonblocking(true)?;
        let local = sock.local_addr()?.port();
        let listener = tokio::net::TcpListener::from_std(sock)?;
        let router = Router::new().fallback(forward).with_state(app.clone());
        tauri::async_runtime::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        *port = Some(local);
    }
    let suffix = match *port {
        Some(80) => String::new(),
        Some(n) => format!(":{n}"),
        None => unreachable!(),
    };
    let mut routes = proxy.routes.lock().unwrap();
    let mut name = slug(&p.name);
    if routes.get(&name).is_some_and(|other| other != &id) {
        name = format!("{}-{}", name, p.port)
    }
    if routes.get(&name).is_some_and(|other| other != &id) {
        return Err(AppError::msg("Local domain in use"));
    }
    routes.insert(name.clone(), id);
    Ok(format!("http://{name}.localhost{suffix}"))
}
async fn forward(State(app): State<tauri::AppHandle>, mut req: Request) -> Response {
    let state = app.state::<AppState>();
    let bad = StatusCode::BAD_GATEWAY;
    if req.method() == Method::CONNECT || req.uri().authority().is_some() {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let Some(host) = req
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(':').next())
        .and_then(|v| v.strip_suffix(".localhost"))
    else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Some(id) = state.proxy.routes.lock().unwrap().get(host).cloned() else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Some(port) = state
        .runtime
        .managed_ports()
        .into_iter()
        .find(|(_, owner)| owner == &id)
        .map(|(p, _)| p)
    else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    if Some(port) == *state.proxy.port.lock().unwrap() {
        return bad.into_response();
    }
    let socket = match tokio::net::TcpStream::connect(("127.0.0.1", port)).await {
        Ok(s) => s,
        Err(_) => match tokio::net::TcpStream::connect(("::1", port)).await {
            Ok(s) => s,
            Err(_) => return bad.into_response(),
        },
    };
    let Ok((mut tx, conn)) = hyper::client::conn::http1::handshake(TokioIo::new(socket)).await else {
        return bad.into_response();
    };
    tokio::spawn(async move {
        let _ = conn.with_upgrades().await;
    });
    let upgrade = req
        .headers()
        .get(header::UPGRADE)
        .is_some_and(|h| h.as_bytes().eq_ignore_ascii_case(b"websocket"));
    let client = upgrade.then(|| hyper::upgrade::on(&mut req));
    for h in [
        "proxy-authorization",
        "proxy-connection",
        "forwarded",
        "x-forwarded-host",
        "x-forwarded-for",
        "x-forwarded-proto",
    ] {
        req.headers_mut().remove(h);
    }
    if !upgrade {
        req.headers_mut().remove(header::CONNECTION);
        req.headers_mut().remove(header::UPGRADE);
    }
    let Ok(Ok(mut resp)) = tokio::time::timeout(Duration::from_secs(60), tx.send_request(req)).await else {
        return bad.into_response();
    };
    if resp.status() == StatusCode::SWITCHING_PROTOCOLS {
        let Some(client) = client else {
            return bad.into_response();
        };
        let backend = hyper::upgrade::on(&mut resp);
        tokio::spawn(async move {
            if let (Ok(a), Ok(b)) = tokio::join!(client, backend) {
                let _ = tokio::io::copy_bidirectional(&mut TokioIo::new(a), &mut TokioIo::new(b)).await;
            }
        });
    }
    resp.map(axum::body::Body::new)
}
#[cfg(test)]
mod tests {
    #[test]
    fn slugs() {
        assert_eq!(super::slug("My.App 2"), "my-app-2");
        assert_eq!(super::slug("имя"), "project");
    }
}
