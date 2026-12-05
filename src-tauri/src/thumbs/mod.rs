//! Website thumbnails via a headless Chromium-based browser (Edge or Chrome).

use crate::config::ConfigStore;
use crate::error::{AppError, Result};
use crate::events::{emit, Emitter};
use crate::platform;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ThumbInfo {
    pub id: String,
    pub path: String,
    /// File modification time, Unix ms. Used by the UI for cache busting.
    pub ts: u64,
}

pub struct Thumbs {
    dir: PathBuf,
    store: Arc<ConfigStore>,
    emitter: Emitter,
    gate: Semaphore,
}

impl Thumbs {
    pub fn new(dir: PathBuf, store: Arc<ConfigStore>, emitter: Emitter) -> Result<Arc<Self>> {
        std::fs::create_dir_all(&dir)?;
        Ok(Arc::new(Self { dir, store, emitter, gate: Semaphore::new(1) }))
    }

    fn final_path(&self, id: &str) -> PathBuf {
        self.dir.join(format!("{id}.png"))
    }

    pub fn info(&self, id: &str) -> Option<ThumbInfo> {
        let path = self.final_path(id);
        let meta = std::fs::metadata(&path).ok()?;
        let ts = meta
            .modified()
            .ok()
            .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        Some(ThumbInfo { id: id.into(), path: path.to_string_lossy().into(), ts })
    }

    pub fn all(&self) -> Vec<ThumbInfo> {
        self.store.projects().iter().filter_map(|p| self.info(&p.id)).collect()
    }

    pub fn remove(&self, id: &str) {
        let _ = std::fs::remove_file(self.final_path(id));
    }

    /// Take one screenshot of `http://localhost:<port>/`. Serialized: one browser at a time.
    pub async fn capture(&self, id: &str, port: u16) -> Result<ThumbInfo> {
        let _permit = self.gate.acquire().await.map_err(|e| AppError::msg(e.to_string()))?;
        let configured = self.store.settings().browser_path.map(PathBuf::from).filter(|p| p.is_file());
        let browser = configured
            .or_else(platform::find_browser)
            .ok_or_else(|| AppError::msg("No Edge or Chrome found. Set a browser path in Settings."))?;

        let profile = std::env::temp_dir().join(format!("portdock-profile-{}", uuid::Uuid::new_v4()));
        let out = self.dir.join(format!("{id}.tmp.png"));
        let _ = std::fs::remove_file(&out);

        let mut cmd = tokio::process::Command::new(&browser);
        cmd.args([
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-extensions",
            "--force-device-scale-factor=1",
            "--window-size=1280,800",
            "--virtual-time-budget=4000",
        ])
        .arg(format!("--user-data-dir={}", profile.display()))
        .arg(format!("--screenshot={}", out.display()))
        .arg(format!("http://localhost:{port}/"))
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(0x0800_0000);

        let mut child = cmd.spawn().map_err(|e| AppError::msg(format!("Cannot start browser: {e}")))?;
        let pid = child.id();
        let outcome = tokio::time::timeout(Duration::from_secs(25), child.wait()).await;
        let result = match outcome {
            Ok(Ok(status)) if status.success() => Ok(()),
            Ok(Ok(status)) => Err(AppError::msg(format!("Browser exited with {status}"))),
            Ok(Err(e)) => Err(AppError::msg(e.to_string())),
            Err(_) => {
                if let Some(pid) = pid {
                    let _ = platform::kill_tree(pid);
                }
                Err(AppError::msg("Screenshot timed out after 25 s"))
            }
        };
        // Browser helpers can hold the profile open for a moment.
        let profile2 = profile.clone();
        tauri::async_runtime::spawn_blocking(move || {
            for _ in 0..10 {
                if std::fs::remove_dir_all(&profile2).is_ok() || !profile2.exists() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(300));
            }
        });
        result?;

        let len = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
        if len == 0 {
            return Err(AppError::msg("Browser produced no screenshot"));
        }
        std::fs::rename(&out, self.final_path(id))?;
        self.info(id).ok_or_else(|| AppError::msg("Thumbnail missing after capture"))
    }

    /// Fire-and-forget capture that reports through events.
    pub fn capture_later(self: &Arc<Self>, id: String, port: u16, delay: Duration) {
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(delay).await;
            match me.capture(&id, port).await {
                Ok(info) => emit(&me.emitter, "thumb://updated", &info),
                Err(e) => emit(&me.emitter, "thumb://failed", &serde_json::json!({ "id": id, "error": e.to_string() })),
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ConfigStore;

    #[tokio::test]
    async fn captures_a_real_png_from_static_server() {
        if platform::find_browser().is_none() {
            eprintln!("no browser installed, skipping");
            return;
        }
        let work = std::env::temp_dir().join(format!("portdock-thumb-{}", uuid::Uuid::new_v4()));
        let site = work.join("site");
        std::fs::create_dir_all(&site).unwrap();
        std::fs::write(site.join("index.html"), "<html><body style='margin:0;background:#c0392b'><h1>thumb</h1></body></html>").unwrap();
        let port = {
            let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            l.local_addr().unwrap().port()
        };
        let server = crate::static_server::start(site, port, false).unwrap();

        let store = Arc::new(ConfigStore::load(work.join("config.json")).unwrap());
        let thumbs = Thumbs::new(work.join("thumbs"), store, crate::events::noop()).unwrap();
        let info = thumbs.capture("abc", port).await.expect("capture failed");
        server.abort();

        let bytes = std::fs::read(&info.path).unwrap();
        assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
        assert!(bytes.len() > 500);
        // IHDR width/height must be the requested viewport.
        let w = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
        let h = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
        assert_eq!((w, h), (1280, 800));
        assert!(thumbs.info("abc").is_some());
        thumbs.remove("abc");
        assert!(thumbs.info("abc").is_none());
    }
}
