//! Stack auto-detection: figure out how to run a folder.

use crate::config::ProjectKind;
use serde::Serialize;
use std::path::Path;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StackDetection {
    pub kind: ProjectKind,
    pub framework: Option<String>,
    pub name: String,
    /// Command with a `{PORT}` placeholder; `None` for static (served in-process).
    pub suggested_command: Option<String>,
    pub scripts: Vec<String>,
    pub suggested_script: Option<String>,
    pub suggested_port: u16,
    pub port_env_var: String,
}

pub fn folder_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "project".into())
}

pub fn detect(path: &Path) -> StackDetection {
    let base = StackDetection {
        kind: ProjectKind::Custom,
        framework: None,
        name: folder_name(path),
        suggested_command: None,
        scripts: vec![],
        suggested_script: None,
        suggested_port: 3000,
        port_env_var: "PORT".into(),
    };
    if let Some(d) = node::detect(path, &base) {
        return d;
    }
    if let Some(d) = python::detect(path, &base) {
        return d;
    }
    if path.join("index.html").is_file() {
        return StackDetection {
            kind: ProjectKind::Static,
            framework: Some("static".into()),
            suggested_port: 8080,
            ..base
        };
    }
    base
}

/// Command for a specific node script (used when the user picks a different script).
pub fn node_command_for_script(path: &Path, script: &str) -> String {
    node::command(path, script, node::framework_of(path).as_deref())
}

mod node {
    use super::*;

    fn read_pkg(path: &Path) -> Option<serde_json::Value> {
        serde_json::from_str(&std::fs::read_to_string(path.join("package.json")).ok()?).ok()
    }

    pub fn framework_of(path: &Path) -> Option<String> {
        let pkg = read_pkg(path)?;
        framework(&pkg)
    }

    fn framework(pkg: &serde_json::Value) -> Option<String> {
        let has = |name: &str| {
            ["dependencies", "devDependencies"].iter().any(|k| pkg.get(k).and_then(|d| d.get(name)).is_some())
        };
        ["next", "nuxt", "astro", "vite", "react-scripts"].into_iter().find(|n| has(n)).map(|s| s.to_string())
    }

    pub fn command(path: &Path, script: &str, fw: Option<&str>) -> String {
        let (runner, sep) = if path.join("pnpm-lock.yaml").is_file() {
            ("pnpm run", " --")
        } else if path.join("yarn.lock").is_file() {
            ("yarn run", "")
        } else {
            ("npm run", " --")
        };
        let base = if script == "start" && runner == "npm run" { "npm start".to_string() } else { format!("{runner} {script}") };
        let dev_like = script == "dev" || script == "start" || script == "serve";
        let args = match fw {
            Some("vite") if dev_like => " --port {PORT} --strictPort",
            Some("next") if dev_like => " -p {PORT}",
            Some("astro") | Some("nuxt") if dev_like => " --port {PORT}",
            _ => "",
        };
        if args.is_empty() { base } else { format!("{base}{sep}{args}") }
    }

    pub fn detect(path: &Path, base: &StackDetection) -> Option<StackDetection> {
        let pkg = read_pkg(path)?;
        let scripts: Vec<String> = pkg
            .get("scripts")
            .and_then(|s| s.as_object())
            .map(|o| o.keys().cloned().collect())
            .unwrap_or_default();
        let chosen = ["dev", "start", "serve"].into_iter().find(|s| scripts.iter().any(|x| x == s));
        let Some(script) = chosen else {
            // No runnable script: a plain index.html next to package.json is still servable.
            return None;
        };
        let fw = framework(&pkg);
        let port = match fw.as_deref() {
            Some("vite") => 5173,
            Some("astro") => 4321,
            _ => 3000,
        };
        let name = pkg.get("name").and_then(|n| n.as_str()).filter(|n| !n.is_empty()).map(|n| n.to_string());
        Some(StackDetection {
            kind: ProjectKind::Node,
            framework: fw.clone().or(Some("node".into())),
            name: name.unwrap_or_else(|| base.name.clone()),
            suggested_command: Some(command(path, script, fw.as_deref())),
            scripts,
            suggested_script: Some(script.into()),
            suggested_port: port,
            port_env_var: "PORT".into(),
        })
    }
}

mod python {
    use super::*;

    pub fn detect(path: &Path, base: &StackDetection) -> Option<StackDetection> {
        let entry = ["manage.py", "app.py", "main.py", "server.py"].into_iter().find(|f| path.join(f).is_file())?;
        let stem = entry.trim_end_matches(".py");
        let mut text = std::fs::read_to_string(path.join(entry)).unwrap_or_default();
        text.push_str(&std::fs::read_to_string(path.join("requirements.txt")).unwrap_or_default());
        let text = text.to_lowercase();

        let (fw, cmd, port) = if entry == "manage.py" {
            ("django", "python manage.py runserver {PORT}".to_string(), 8000)
        } else if text.contains("fastapi") {
            ("fastapi", format!("python -m uvicorn {stem}:app --port {{PORT}}"), 8000)
        } else if text.contains("flask") {
            ("flask", format!("python -m flask --app {stem} run --port {{PORT}}"), 5000)
        } else if entry == "server.py" {
            ("python", "python server.py".to_string(), 8000)
        } else {
            ("python", "python -m http.server {PORT}".to_string(), 8000)
        };
        Some(StackDetection {
            kind: ProjectKind::Python,
            framework: Some(fw.into()),
            suggested_command: Some(cmd),
            suggested_port: port,
            ..base.clone()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(files: &[(&str, &str)]) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("portdock-detect-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        for (n, c) in files {
            std::fs::write(d.join(n), c).unwrap();
        }
        d
    }

    #[test]
    fn static_html() {
        let d = detect(&fixture(&[("index.html", "<h1>hi</h1>")]));
        assert_eq!(d.kind, ProjectKind::Static);
        assert_eq!(d.suggested_command, None);
        assert_eq!(d.suggested_port, 8080);
    }

    #[test]
    fn vite_project_beats_index_html() {
        let d = detect(&fixture(&[
            ("index.html", ""),
            ("package.json", r#"{"name":"my-vite","scripts":{"dev":"vite","build":"vite build"},"devDependencies":{"vite":"^5"}}"#),
        ]));
        assert_eq!(d.kind, ProjectKind::Node);
        assert_eq!(d.framework.as_deref(), Some("vite"));
        assert_eq!(d.name, "my-vite");
        assert_eq!(d.suggested_command.as_deref(), Some("npm run dev -- --port {PORT} --strictPort"));
        assert_eq!(d.suggested_port, 5173);
        assert!(d.scripts.contains(&"build".to_string()));
    }

    #[test]
    fn next_and_plain_start() {
        let n = detect(&fixture(&[("package.json", r#"{"scripts":{"dev":"next dev"},"dependencies":{"next":"14"}}"#)]));
        assert_eq!(n.suggested_command.as_deref(), Some("npm run dev -- -p {PORT}"));
        let s = detect(&fixture(&[("package.json", r#"{"scripts":{"start":"node server.js"}}"#)]));
        assert_eq!(s.suggested_command.as_deref(), Some("npm start"));
        assert_eq!(s.suggested_port, 3000);
    }

    #[test]
    fn package_without_dev_script_falls_back_to_static() {
        let d = detect(&fixture(&[("index.html", ""), ("package.json", r#"{"scripts":{"build":"x"}}"#)]));
        assert_eq!(d.kind, ProjectKind::Static);
    }

    #[test]
    fn python_flavours() {
        let f = detect(&fixture(&[("app.py", "from flask import Flask\napp = Flask(__name__)")]));
        assert_eq!(f.framework.as_deref(), Some("flask"));
        assert_eq!(f.suggested_command.as_deref(), Some("python -m flask --app app run --port {PORT}"));
        let a = detect(&fixture(&[("main.py", "from fastapi import FastAPI")]));
        assert_eq!(a.suggested_command.as_deref(), Some("python -m uvicorn main:app --port {PORT}"));
        let dj = detect(&fixture(&[("manage.py", "")]));
        assert_eq!(dj.suggested_command.as_deref(), Some("python manage.py runserver {PORT}"));
        let plain = detect(&fixture(&[("main.py", "print(1)")]));
        assert_eq!(plain.suggested_command.as_deref(), Some("python -m http.server {PORT}"));
    }

    #[test]
    fn unknown_folder_is_custom() {
        let d = detect(&fixture(&[("readme.txt", "")]));
        assert_eq!(d.kind, ProjectKind::Custom);
        assert_eq!(d.suggested_command, None);
    }

    #[test]
    fn pnpm_lockfile_changes_runner() {
        let p = fixture(&[("package.json", r#"{"scripts":{"dev":"vite"},"devDependencies":{"vite":"5"}}"#), ("pnpm-lock.yaml", "")]);
        assert_eq!(detect(&p).suggested_command.as_deref(), Some("pnpm run dev -- --port {PORT} --strictPort"));
        assert_eq!(node_command_for_script(&p, "build"), "pnpm run build");
    }
}
