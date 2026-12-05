use super::model::*;
use crate::error::{AppError, Result};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// JSON-file backed store. Writes are atomic (tmp file + rename).
pub struct ConfigStore {
    path: PathBuf,
    cfg: Mutex<Config>,
}

impl ConfigStore {
    pub fn load(path: PathBuf) -> Result<Self> {
        let cfg = match std::fs::read_to_string(&path) {
            Ok(text) => match serde_json::from_str::<Config>(&text) {
                Ok(c) => c,
                Err(_) => {
                    // Corrupt file: keep a backup and start fresh instead of crashing.
                    let _ = std::fs::rename(&path, path.with_extension("json.bak"));
                    Config::default()
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Config::default(),
            Err(e) => return Err(e.into()),
        };
        Ok(Self { path, cfg: Mutex::new(cfg) })
    }

    fn write(path: &Path, cfg: &Config) -> Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(cfg)?)?;
        std::fs::rename(&tmp, path)?;
        Ok(())
    }

    pub fn projects(&self) -> Vec<Project> {
        self.cfg.lock().unwrap().projects.clone()
    }

    pub fn get(&self, id: &str) -> Result<Project> {
        self.cfg
            .lock()
            .unwrap()
            .projects
            .iter()
            .find(|p| p.id == id)
            .cloned()
            .ok_or_else(|| AppError::NotFound(format!("project {id}")))
    }

    pub fn settings(&self) -> Settings {
        self.cfg.lock().unwrap().settings.clone()
    }

    pub fn set_settings(&self, s: Settings) -> Result<Settings> {
        let mut g = self.cfg.lock().unwrap();
        g.settings = s.clone();
        Self::write(&self.path, &g)?;
        Ok(s)
    }

    fn validate(cfg: &Config, id: Option<&str>, name: &str, path: &str, port: u16) -> Result<()> {
        if name.trim().is_empty() {
            return Err(AppError::msg("Project name is required"));
        }
        if !Path::new(path).is_dir() {
            return Err(AppError::msg(format!("Folder does not exist: {path}")));
        }
        if port == 0 {
            return Err(AppError::msg("Port must be between 1 and 65535"));
        }
        if let Some(other) = cfg.projects.iter().find(|p| p.port == port && Some(p.id.as_str()) != id) {
            return Err(AppError::msg(format!("Port {port} is already used by project '{}'", other.name)));
        }
        Ok(())
    }

    pub fn add(&self, d: ProjectDraft) -> Result<Project> {
        let mut g = self.cfg.lock().unwrap();
        Self::validate(&g, None, &d.name, &d.path, d.port)?;
        let p = Project {
            id: uuid::Uuid::new_v4().to_string(),
            name: d.name.trim().to_string(),
            path: d.path,
            kind: d.kind,
            command: d.command.filter(|c| !c.trim().is_empty()),
            port: d.port,
            env: d.env,
            port_env_var: d.port_env_var,
            auto_start: d.auto_start,
            pinned: d.pinned,
            created_at: now_ms(),
        };
        g.projects.push(p.clone());
        Self::write(&self.path, &g)?;
        Ok(p)
    }

    pub fn update(&self, p: Project) -> Result<Project> {
        let mut g = self.cfg.lock().unwrap();
        Self::validate(&g, Some(&p.id), &p.name, &p.path, p.port)?;
        let slot = g
            .projects
            .iter_mut()
            .find(|x| x.id == p.id)
            .ok_or_else(|| AppError::NotFound(format!("project {}", p.id)))?;
        let created = slot.created_at;
        *slot = Project { created_at: created, command: p.command.filter(|c| !c.trim().is_empty()), ..p };
        let out = slot.clone();
        Self::write(&self.path, &g)?;
        Ok(out)
    }

    pub fn toggle_pin(&self, id: &str) -> Result<Project> {
        let mut g = self.cfg.lock().unwrap();
        let slot = g
            .projects
            .iter_mut()
            .find(|x| x.id == id)
            .ok_or_else(|| AppError::NotFound(format!("project {id}")))?;
        slot.pinned = !slot.pinned;
        let out = slot.clone();
        Self::write(&self.path, &g)?;
        Ok(out)
    }

    pub fn delete(&self, id: &str) -> Result<()> {
        let mut g = self.cfg.lock().unwrap();
        let before = g.projects.len();
        g.projects.retain(|p| p.id != id);
        if g.projects.len() == before {
            return Err(AppError::NotFound(format!("project {id}")));
        }
        Self::write(&self.path, &g)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("portdock-test-{tag}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn draft(dir: &Path, name: &str, port: u16) -> ProjectDraft {
        ProjectDraft {
            name: name.into(),
            path: dir.to_string_lossy().into(),
            kind: ProjectKind::Static,
            command: None,
            port,
            env: Default::default(),
            port_env_var: "PORT".into(),
            auto_start: false,
            pinned: false,
        }
    }

    #[test]
    fn crud_roundtrip_persists() {
        let dir = tmp_dir("crud");
        let file = dir.join("config.json");
        let s = ConfigStore::load(file.clone()).unwrap();
        let p = s.add(draft(&dir, "site", 8080)).unwrap();
        let mut edited = p.clone();
        edited.name = "renamed".into();
        edited.port = 9090;
        s.update(edited).unwrap();

        let reloaded = ConfigStore::load(file).unwrap();
        let got = reloaded.get(&p.id).unwrap();
        assert_eq!(got.name, "renamed");
        assert_eq!(got.port, 9090);
        assert_eq!(got.created_at, p.created_at);

        reloaded.delete(&p.id).unwrap();
        assert!(reloaded.projects().is_empty());
        assert!(reloaded.delete(&p.id).is_err());
    }

    #[test]
    fn rejects_duplicate_port_missing_dir_and_empty_name() {
        let dir = tmp_dir("validate");
        let s = ConfigStore::load(dir.join("config.json")).unwrap();
        s.add(draft(&dir, "a", 3000)).unwrap();
        assert!(s.add(draft(&dir, "b", 3000)).is_err());
        assert!(s.add(draft(&dir, "  ", 3001)).is_err());
        assert!(s.add(draft(&dir.join("nope"), "c", 3002)).is_err());
        assert!(s.add(draft(&dir, "d", 0)).is_err());
    }

    #[test]
    fn corrupt_file_is_backed_up() {
        let dir = tmp_dir("corrupt");
        let file = dir.join("config.json");
        std::fs::write(&file, "{ not json").unwrap();
        let s = ConfigStore::load(file.clone()).unwrap();
        assert!(s.projects().is_empty());
        assert!(file.with_extension("json.bak").exists());
    }

    #[test]
    fn old_config_without_optional_fields_loads() {
        let dir = tmp_dir("old");
        let file = dir.join("config.json");
        std::fs::write(&file, r#"{"version":1,"projects":[{"id":"x","name":"n","path":"p","kind":"node","command":"npm start","port":3000,"createdAt":1}]}"#).unwrap();
        let s = ConfigStore::load(file).unwrap();
        let p = s.get("x").unwrap();
        assert_eq!(p.port_env_var, "PORT");
        assert!(!p.pinned);
        assert_eq!(s.settings().radar_interval_secs, 3);
        assert!(!s.settings().launch_at_startup);
        assert!(s.settings().auto_check_updates);
    }

    #[test]
    fn toggle_pin_persists() {
        let dir = tmp_dir("pin");
        let file = dir.join("config.json");
        let s = ConfigStore::load(file.clone()).unwrap();
        let p = s.add(draft(&dir, "pinned-app", 4100)).unwrap();
        assert!(!p.pinned);

        let p1 = s.toggle_pin(&p.id).unwrap();
        assert!(p1.pinned);
        assert!(ConfigStore::load(file.clone()).unwrap().get(&p.id).unwrap().pinned);

        let p2 = s.toggle_pin(&p.id).unwrap();
        assert!(!p2.pinned);
        assert!(!ConfigStore::load(file).unwrap().get(&p.id).unwrap().pinned);
    }
}
