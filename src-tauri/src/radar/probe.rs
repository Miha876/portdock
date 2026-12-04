use regex::Regex;
use std::sync::OnceLock;
use std::time::Duration;

pub struct ProbeResult {
    pub title: Option<String>,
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
    let t = t.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'");
    if t.is_empty() { None } else { Some(t.chars().take(120).collect()) }
}

/// Short GET to `/`. Returns `Some` only if the peer speaks HTTP.
pub async fn probe(host: &str, port: u16) -> Option<ProbeResult> {
    let mut resp = client().get(format!("http://{host}:{port}/")).send().await.ok()?;
    let mut body: Vec<u8> = Vec::new();
    while body.len() < 32 * 1024 {
        match resp.chunk().await {
            Ok(Some(c)) => body.extend_from_slice(&c),
            _ => break,
        }
    }
    Some(ProbeResult { title: extract_title(&String::from_utf8_lossy(&body)) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn extracts_titles() {
        assert_eq!(extract_title("<html><head><TITLE>\n  Hello  &amp; world \n</TITLE>").as_deref(), Some("Hello & world"));
        assert_eq!(extract_title("<title></title>"), None);
        assert_eq!(extract_title("no title here"), None);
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
        let port = serve("HTTP/1.1 200 OK\r\nContent-Length: 30\r\nConnection: close\r\n\r\n<title>My App</title>.........").await;
        let r = probe("127.0.0.1", port).await.expect("should be web");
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
