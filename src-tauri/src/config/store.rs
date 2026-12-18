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
        Ok(Self {
            path,
            cfg: Mutex::new(cfg),
        })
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
        if let Some(other) = cfg
            .projects
            .iter()
            .find(|p| p.port == port && Some(p.id.as_str()) != id)
        {
            return Err(AppError::msg(format!(
                "Port {port} is already used by project '{}'",
                other.name
            )));
        }
        Ok(())
    }

    fn from_draft(d: ProjectDraft) -> Project {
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
            lan_access: d.lan_access,
            created_at: now_ms(),
        };
        p
    }
    /// Validate all ports and paths before committing a workspace in one file replacement.
    pub fn import_batch(&self, draft: Vec<(ProjectDraft, String)>, name: Option<String>) -> Result<Option<Stack>> {
        let mut current = self.cfg.lock().unwrap();
        let mut next = current.clone();
        let mut ids = Vec::new();
        let mut checks = std::collections::BTreeMap::new();
        for (mut d, check) in draft {
            Self::validate(&next, None, &d.name, &d.path, d.port)?;
            d.auto_start = false;
            d.lan_access = false;
            let p = Self::from_draft(d);
            ids.push(p.id.clone());
            checks.insert(p.id.clone(), check);
            next.projects.push(p);
        }
        let stack = if let Some(name) = name {
            if name.trim().is_empty() {
                return Err(AppError::msg("Missing stack name"));
            }
            let st = Stack {
                id: uuid::Uuid::new_v4().to_string(),
                name,
                project_ids: ids,
                sequential: true,
                checks,
                failure: "rollback".into(),
            };
            next.stacks.push(st.clone());
            Some(st)
        } else {
            None
        };
        Self::write(&self.path, &next)?;
        *current = next;
        Ok(stack)
    }
    pub fn add(&self, d: ProjectDraft) -> Result<Project> {
        let mut g = self.cfg.lock().unwrap();
        Self::validate(&g, None, &d.name, &d.path, d.port)?;
        let p = Self::from_draft(d);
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
        *slot = Project {
            created_at: created,
            command: p.command.filter(|c| !c.trim().is_empty()),
            ..p
        };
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
        for stack in &mut g.stacks {
            stack.project_ids.retain(|pid| pid != id);
            stack.checks.remove(id);
        }
        Self::write(&self.path, &g)
    }

    pub fn stacks(&self) -> Vec<Stack> {
        self.cfg.lock().unwrap().stacks.clone()
    }

    pub fn get_stack(&self, id: &str) -> Result<Stack> {
        self.cfg
            .lock()
            .unwrap()
            .stacks
            .iter()
            .find(|s| s.id == id)
            .cloned()
            .ok_or_else(|| AppError::NotFound(format!("stack {id}")))
    }

    fn clean_stack_projects(cfg: &Config, project_ids: Vec<String>) -> Vec<String> {
        let mut seen = std::collections::HashSet::new();
        project_ids
            .into_iter()
            .filter(|pid| cfg.projects.iter().any(|p| p.id == *pid) && seen.insert(pid.clone()))
            .collect()
    }

    pub fn add_stack(&self, d: StackDraft) -> Result<Stack> {
        let mut g = self.cfg.lock().unwrap();
        let name = d.name.trim().to_string();
        if name.is_empty() {
            return Err(AppError::msg("Stack name is required"));
        }
        let project_ids = Self::clean_stack_projects(&g, d.project_ids);
        if project_ids.is_empty() {
            return Err(AppError::msg("Select at least one project"));
        }
        let stack = Stack {
            id: uuid::Uuid::new_v4().to_string(),
            name,
            project_ids,
            sequential: d.sequential,
            checks: d.checks,
            failure: d.failure,
        };
        g.stacks.push(stack.clone());
        Self::write(&self.path, &g)?;
        Ok(stack)
    }

    pub fn update_stack(&self, s: Stack) -> Result<Stack> {
        let mut g = self.cfg.lock().unwrap();
        let name = s.name.trim().to_string();
        if name.is_empty() {
            return Err(AppError::msg("Stack name is required"));
        }
        let project_ids = Self::clean_stack_projects(&g, s.project_ids);
        if project_ids.is_empty() {
            return Err(AppError::msg("Select at least one project"));
        }
        let slot = g
            .stacks
            .iter_mut()
            .find(|x| x.id == s.id)
            .ok_or_else(|| AppError::NotFound(format!("stack {}", s.id)))?;
        slot.name = name;
        slot.project_ids = project_ids;
        slot.sequential = s.sequential;
        slot.checks = s.checks;
        slot.failure = s.failure;
        let out = slot.clone();
        Self::write(&self.path, &g)?;
        Ok(out)
    }

    pub fn delete_stack(&self, id: &str) -> Result<()> {
        let mut g = self.cfg.lock().unwrap();
        let before = g.stacks.len();
        g.stacks.retain(|s| s.id != id);
        if g.stacks.len() == before {
            return Err(AppError::NotFound(format!("stack {id}")));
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
            lan_access: false,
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
        assert!(s.stacks().is_empty());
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

    #[test]
    fn stack_crud_and_project_delete_cleanup() {
        let dir = tmp_dir("stacks");
        let file = dir.join("config.json");
        let s = ConfigStore::load(file.clone()).unwrap();
        let p1 = s.add(draft(&dir, "web", 3000)).unwrap();
        let p2 = s.add(draft(&dir, "api", 8000)).unwrap();

        // Rejects empty name or empty project list
        assert!(s
            .add_stack(StackDraft {
                name: "  ".into(),
                project_ids: vec![p1.id.clone()],
                checks: Default::default(),
                failure: String::new(),
                sequential: false
            })
            .is_err());
        assert!(s
            .add_stack(StackDraft {
                name: "empty".into(),
                project_ids: vec![],
                checks: Default::default(),
                failure: String::new(),
                sequential: false
            })
            .is_err());

        // Deduplicates and filters unknown ids
        let st = s
            .add_stack(StackDraft {
                name: " Fullstack ".into(),
                project_ids: vec![p1.id.clone(), "unknown".into(), p1.id.clone(), p2.id.clone()],
                checks: Default::default(),
                failure: String::new(),
                sequential: true,
            })
            .unwrap();
        assert_eq!(st.name, "Fullstack");
        assert_eq!(st.project_ids, vec![p1.id.clone(), p2.id.clone()]);
        assert!(st.sequential);

        // Update persists across reload
        let updated = s
            .update_stack(Stack {
                id: st.id.clone(),
                name: "Dev Stack".into(),
                project_ids: vec![p2.id.clone(), p1.id.clone()],
                checks: Default::default(),
                failure: String::new(),
                sequential: false,
            })
            .unwrap();
        assert_eq!(updated.name, "Dev Stack");
        assert!(!updated.sequential);
        let reloaded = ConfigStore::load(file.clone()).unwrap();
        let loaded_stack = reloaded.get_stack(&st.id).unwrap();
        assert_eq!(loaded_stack.project_ids, vec![p2.id.clone(), p1.id.clone()]);
        assert!(!loaded_stack.sequential);

        // Deleting a project automatically cleans its id from all stacks
        reloaded.delete(&p1.id).unwrap();
        let reloaded2 = ConfigStore::load(file).unwrap();
        assert_eq!(reloaded2.get_stack(&st.id).unwrap().project_ids, vec![p2.id.clone()]);

        // Delete stack
        reloaded2.delete_stack(&st.id).unwrap();
        assert!(reloaded2.stacks().is_empty());
        assert!(reloaded2.delete_stack(&st.id).is_err());
    }

    #[test]
    fn lan_access_defaults_false_for_legacy_config() {
        let dir = tmp_dir("lan-compat");
        let file = dir.join("config.json");
        let legacy = serde_json::json!({
            "version": 1,
            "settings": {},
            "projects": [{
                "id": "p1",
                "name": "legacy-static",
                "path": dir.to_string_lossy(),
                "kind": "static",
                "command": null,
                "port": 8081,
                "env": {},
                "portEnvVar": "PORT",
                "autoStart": false,
                "pinned": false,
                "createdAt": 1
            }]
        });
        std::fs::write(&file, serde_json::to_string_pretty(&legacy).unwrap()).unwrap();

        let s = ConfigStore::load(file.clone()).unwrap();
        let mut p = s.get("p1").unwrap();
        assert!(!p.lan_access);

        p.lan_access = true;
        s.update(p).unwrap();
        let reloaded = ConfigStore::load(file).unwrap();
        assert!(reloaded.get("p1").unwrap().lan_access);
    }

    #[test]
    fn stack_sequential_defaults_false_for_legacy_config() {
        let dir = tmp_dir("stack-seq-compat");
        let file = dir.join("config.json");
        let legacy = serde_json::json!({
            "version": 1,
            "settings": {},
            "projects": [{
                "id": "p1",
                "name": "api",
                "path": dir.to_string_lossy(),
                "kind": "static",
                "command": null,
                "port": 8082,
                "createdAt": 1
            }],
            "stacks": [{
                "id": "s1",
                "name": "Legacy Stack",
                "projectIds": ["p1"]
            }]
        });
        std::fs::write(&file, serde_json::to_string_pretty(&legacy).unwrap()).unwrap();

        let s = ConfigStore::load(file.clone()).unwrap();
        let mut st = s.get_stack("s1").unwrap();
        assert!(!st.sequential);

        st.sequential = true;
        s.update_stack(st).unwrap();
        let reloaded = ConfigStore::load(file).unwrap();
        assert!(reloaded.get_stack("s1").unwrap().sequential);
    }
}
