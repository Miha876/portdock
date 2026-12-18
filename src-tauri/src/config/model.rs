use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const CONFIG_VERSION: u32 = 1;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ProjectKind {
    Static,
    Node,
    Python,
    Custom,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub radar_interval_secs: u64,
    pub minimize_to_tray: bool,
    pub auto_thumbnail: bool,
    pub browser_path: Option<String>,
    pub theme: String,
    pub language: String,
    pub start_minimized: bool,
    pub launch_at_startup: bool,
    pub auto_check_updates: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            radar_interval_secs: 3,
            minimize_to_tray: true,
            auto_thumbnail: true,
            browser_path: None,
            theme: "system".into(),
            language: "system".into(),
            start_minimized: false,
            launch_at_startup: false,
            auto_check_updates: true,
        }
    }
}

fn default_port_env() -> String {
    "PORT".into()
}

/// A project as persisted in config.json. `created_at` is Unix time in milliseconds.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    pub kind: ProjectKind,
    /// Command line; `{PORT}` is substituted at spawn. `None` for static projects.
    pub command: Option<String>,
    pub port: u16,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default = "default_port_env")]
    pub port_env_var: String,
    #[serde(default)]
    pub auto_start: bool,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub lan_access: bool,
    pub created_at: u64,
}

/// Payload for creating a project (no id / timestamp yet).
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDraft {
    pub name: String,
    pub path: String,
    pub kind: ProjectKind,
    pub command: Option<String>,
    pub port: u16,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default = "default_port_env")]
    pub port_env_var: String,
    #[serde(default)]
    pub auto_start: bool,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub lan_access: bool,
}

/// A named group of projects that can be started or stopped together.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Stack {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub project_ids: Vec<String>,
    #[serde(default)]
    pub sequential: bool,
    #[serde(default)]
    pub checks: BTreeMap<String, String>,
    #[serde(default)]
    pub failure: String,
}

/// Payload for creating a stack (no id yet).
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StackDraft {
    pub name: String,
    #[serde(default)]
    pub project_ids: Vec<String>,
    #[serde(default)]
    pub sequential: bool,
    #[serde(default)]
    pub checks: BTreeMap<String, String>,
    #[serde(default)]
    pub failure: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub version: u32,
    pub settings: Settings,
    pub projects: Vec<Project>,
    #[serde(default)]
    pub stacks: Vec<Stack>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            version: CONFIG_VERSION,
            settings: Settings::default(),
            projects: vec![],
            stacks: vec![],
        }
    }
}
