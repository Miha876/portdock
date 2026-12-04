use regex::Regex;
use std::sync::OnceLock;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct ProbeResult {
    pub status: u16,
    pub content_type: Option<String>,
    pub is_html: bool,
    pub title: Option<String>,
}

const PROCESS_BLACKLIST: &[&str] = &[
    "steam",
    "antigravity",
    "language_server",
    "kimi",
    "kimi-webbridge",
    "clash",
    "flclash",
    "ag_dns",
    "discord",
    "spotify",
    "telegram",
    "svchost",
    "msedge",
    "chrome",
];

const DEV_RUNTIMES: &[&str] = &[
    "node",
    "bun",
    "deno",
    "python",
    "uvicorn",
    "php",
    "ruby",
    "go",
    "dotnet",
    "java",
    "nginx",
    "caddy",
    "portdock",
];

fn normalize_proc(name: &str) -> String {
    let lower = name.to_ascii_lowercase();
    lower.strip_suffix(".exe").unwrap_or(&lower).to_string()
}

pub fn is_blacklisted_process(name: &str) -> bool {
    let norm = normalize_proc(name);
    PROCESS_BLACKLIST.iter().any(|b| norm == *b || norm.contains(b))
}

pub fn is_dev_runtime(name: &str) -> bool {
    let norm = normalize_proc(name);
    DEV_RUNTIMES.iter().any(|r| {
        norm == *r
            || norm.starts_with(&format!("{r}3"))
            || norm.starts_with(&format!("{r}-"))
            || norm.starts_with(&format!("{r}_"))
    })
}

/// Decide whether a listening HTTP endpoint is a real website / web project rather than a
/// desktop background service or an error stub.
pub fn is_web_project(process_name: &str, managed_by: Option<&str>, probe: Option<&ProbeResult>) -> bool {
    if managed_by.is_some() {
        return true;
    }
    if is_blacklisted_process(process_name) {
        return false;
    }
    let Some(r) = probe else {
        return false;
    };
    (200..400).contains(&r.status) && r.is_html
}

fn client() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_millis(400))
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .build()
            .expect("http client")
    })
}

pub fn extract_title(html: &str) -> Option<String> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap());
    let raw = re.captures(html)?.get(1)?.as_str();
    let t = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let t = t
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'");
    if t.is_empty() { None } else { Some(t.chars().take(120).collect()) }
}

fn looks_like_html(content_type: Option<&str>, body: &str) -> bool {
    if let Some(ct) = content_type {
        let low = ct.to_ascii_lowercase();
        if low.contains("text/html") || low.contains("application/xhtml") {
            return true;
        }
        // Explicit non-HTML content type (e.g. application/json, text/plain).
        if !low.is_empty() {
            return false;
        }
    }
    let trimmed = body.trim_start().to_ascii_lowercase();
    trimmed.starts_with("<!doctype html") || trimmed.starts_with("<html") || trimmed.contains("<title")
}

/// Short GET to `/`. Returns `Some` only if the peer speaks HTTP.
pub async fn probe(host: &str, port: u16) -> Option<ProbeResult> {
    let mut resp = client().get(format!("http://{host}:{port}/")).send().await.ok()?;
    let status = resp.status().as_u16();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or(s).trim().to_string());
    let mut body: Vec<u8> = Vec::new();
    while body.len() < 32 * 1024 {
        match resp.chunk().await {
            Ok(Some(c)) => body.extend_from_slice(&c),
            _ => break,
        }
    }
    let text = String::from_utf8_lossy(&body);
    let is_html = looks_like_html(content_type.as_deref(), &text);
    Some(ProbeResult {
        status,
        content_type,
        is_html,
        title: if is_html { extract_title(&text) } else { None },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn extracts_titles() {
        assert_eq!(
            extract_title("<html><head><TITLE>\n  Hello  &amp; world \n</TITLE>").as_deref(),
            Some("Hello & world")
        );
        assert_eq!(extract_title("<title></title>"), None);
        assert_eq!(extract_title("no title here"), None);
    }

    #[test]
    fn classifies_web_projects_and_blacklisted_apps() {
        let html_ok = ProbeResult { status: 200, content_type: Some("text/html".into()), is_html: true, title: Some("App".into()) };
        let html_404 = ProbeResult { status: 404, content_type: Some("text/html".into()), is_html: true, title: Some("404".into()) };
        let json_ok = ProbeResult { status: 200, content_type: Some("application/json".into()), is_html: false, title: None };

        assert!(is_web_project("node.exe", None, Some(&html_ok)));
        assert!(!is_web_project("steam.exe", None, Some(&html_ok)));
        assert!(!is_web_project("steam.exe", None, Some(&html_404)));
        assert!(!is_web_project("Antigravity.exe", None, Some(&html_ok)));
        assert!(!is_web_project("FlClashHelperService.exe", None, Some(&html_ok)));
        assert!(!is_web_project("node.exe", None, Some(&html_404)));
        assert!(!is_web_project("node.exe", None, Some(&json_ok)));
        assert!(is_web_project("custom.exe", Some("proj-1"), Some(&json_ok)));

        assert!(is_dev_runtime("node.exe"));
        assert!(is_dev_runtime("python3.12.exe"));
        assert!(!is_dev_runtime("steam.exe"));
    }

    async fn serve(response: &'static str) -> u16 {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        tokio::spawn(async move {
            loop {
                let Ok((mut s, _)) = l.accept().await else { break };
                let mut b = [0u8; 1024];
                let _ = s.read(&mut b).await;
                let _ = s.write_all(response.as_bytes()).await;
            }
        });
        port
    }

    #[tokio::test]
    async fn detects_http_and_title() {
        let port = serve("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: 30\r\nConnection: close\r\n\r\n<title>My App</title>.........").await;
        let r = probe("127.0.0.1", port).await.expect("should be web");
        assert_eq!(r.status, 200);
        assert!(r.is_html);
        assert_eq!(r.title.as_deref(), Some("My App"));
    }

    #[tokio::test]
    async fn rejects_non_http_service() {
        let port = serve("SSH-2.0-OpenSSH_9.0\r\n").await;
        assert!(probe("127.0.0.1", port).await.is_none());
    }

    #[tokio::test]
    async fn closed_port_is_not_web() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        drop(l);
        assert!(probe("127.0.0.1", port).await.is_none());
    }
}
