//! System tray: quick active/pinned project actions, stop all, open, quit.

use crate::config::Project;
use crate::state::AppState;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

const TRAY_ID: &str = "main";
const MAX_TRAY_PROJECTS: usize = 8;
const REFRESH_DEBOUNCE_MS: u64 = 150;

static REFRESH_GEN: AtomicU64 = AtomicU64::new(0);

struct TrayStrings {
    open_app: &'static str,
    stop_all: &'static str,
    no_quick_projects: &'static str,
    quit: &'static str,
}

const EN: TrayStrings = TrayStrings {
    open_app: "Open PortDock",
    stop_all: "Stop all",
    no_quick_projects: "No active or pinned projects",
    quit: "Quit",
};

const RU: TrayStrings = TrayStrings {
    open_app: "Открыть PortDock",
    stop_all: "Остановить все",
    no_quick_projects: "Нет запущенных или закреплённых",
    quit: "Выход",
};

fn is_ru(lang: &str) -> bool {
    if lang == "ru" {
        return true;
    }
    if lang == "en" {
        return false;
    }
    for key in ["LANG", "LC_ALL", "LANGUAGE"] {
        if let Ok(v) = std::env::var(key) {
            if v.to_ascii_lowercase().starts_with("ru") {
                return true;
            }
        }
    }
    false
}

fn strings(app: &AppHandle) -> &'static TrayStrings {
    let lang = app
        .try_state::<AppState>()
        .map(|s| s.store.settings().language)
        .unwrap_or_else(|| "system".into());
    if is_ru(&lang) { &RU } else { &EN }
}

fn item(app: &AppHandle, id: impl Into<String>, text: &str) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, id.into(), text, true, None::<&str>)
}

/// Pick up to `MAX_TRAY_PROJECTS` projects for the tray quick-access section:
/// active (running/starting) projects first (pinned before unpinned), then stopped pinned projects.
fn select_tray_projects<F>(projects: &[Project], is_active: F) -> (Vec<(Project, bool)>, usize)
where
    F: Fn(&str) -> bool,
{
    let mut active_pinned = Vec::new();
    let mut active_other = Vec::new();
    let mut stopped_pinned = Vec::new();

    for p in projects {
        let active = is_active(&p.id);
        if active {
            if p.pinned {
                active_pinned.push((p.clone(), true));
            } else {
                active_other.push((p.clone(), true));
            }
        } else if p.pinned {
            stopped_pinned.push((p.clone(), false));
        }
    }

    let active_count = active_pinned.len() + active_other.len();
    let selected = active_pinned
        .into_iter()
        .chain(active_other)
        .chain(stopped_pinned)
        .take(MAX_TRAY_PROJECTS)
        .collect();
    (selected, active_count)
}

fn make_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let t = strings(app);
    let menu = Menu::new(app)?;

    let (quick_projects, active_count) = app
        .try_state::<AppState>()
        .map(|s| {
            let list = s.store.projects();
            select_tray_projects(&list, |id| s.runtime.is_active(id))
        })
        .unwrap_or_default();

    if quick_projects.is_empty() {
        menu.append(&MenuItem::with_id(app, "none", t.no_quick_projects, false, None::<&str>)?)?;
    } else {
        for (p, active) in quick_projects {
            let (prefix, action) = if active { ("●", "tray_open") } else { ("○", "tray_start") };
            let label = format!("{prefix} {}  :{}", p.name, p.port);
            menu.append(&item(app, format!("{action}:{}", p.id), &label)?)?;
        }
    }

    menu.append(&PredefinedMenuItem::separator(app)?)?;

    if active_count > 0 {
        let label = format!("{} ({active_count})", t.stop_all);
        menu.append(&item(app, "stop_all", &label)?)?;
    }
    menu.append(&item(app, "show", t.open_app)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&item(app, "quit", t.quit)?)?;
    Ok(menu)
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    if let Some(state) = app.try_state::<AppState>() {
        state.radar.resume_visible();
    }
    let _ = app.emit("window://shown", ());
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let mut b = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("PortDock")
        .menu(&make_menu(app)?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| handle_menu(app, ev.id.as_ref()))
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.build(app)?;
    Ok(())
}

fn refresh_now(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(TRAY_ID), make_menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}

/// Schedule a debounced tray menu rebuild after projects or run states change.
pub fn refresh(app: &AppHandle) {
    let gen = REFRESH_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(REFRESH_DEBOUNCE_MS)).await;
        if REFRESH_GEN.load(Ordering::SeqCst) == gen {
            refresh_now(&app);
        }
    });
}

fn handle_menu(app: &AppHandle, id: &str) {
    let (action, arg) = id.split_once(':').unwrap_or((id, ""));
    match action {
        "show" => show_main(app),
        "quit" => app.exit(0),
        "stop_all" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let state = app.state::<AppState>();
                let rt = state.runtime.clone();
                let tn = state.tunnels.clone();
                let res = tauri::async_runtime::spawn_blocking(move || {
                    tn.stop_all_blocking();
                    rt.stop_all_blocking();
                })
                .await;
                if let Err(e) = res {
                    let _ = app.emit("app://error", e.to_string());
                }
                let snap = app.state::<AppState>().runtime.snapshot(false).await;
                let _ = app.emit("runtime://changed", &snap);
                refresh(&app);
            });
        }
        "tray_open" | "tray_start" => {
            let app = app.clone();
            let arg = arg.to_string();
            let action = action.to_string();
            tauri::async_runtime::spawn(async move {
                let state = app.state::<AppState>();
                let res = async {
                    let p = state.store.get(&arg)?;
                    if action == "tray_open" || state.runtime.is_active(&p.id) {
                        crate::platform::open_path_or_url(&format!("http://localhost:{}", p.port))
                    } else {
                        state.runtime.start(&p).await
                    }
                }
                .await;
                if let Err(e) = res {
                    let _ = app.emit("app://error", e.to_string());
                }
            });
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ProjectKind;

    fn proj(id: &str, pinned: bool) -> Project {
        Project {
            id: id.into(),
            name: id.into(),
            path: ".".into(),
            kind: ProjectKind::Static,
            command: None,
            port: 3000,
            env: Default::default(),
            port_env_var: "PORT".into(),
            auto_start: false,
            pinned,
            lan_access: false,
            created_at: 1,
        }
    }

    #[test]
    fn tray_projects_prioritizes_active_then_pinned_and_caps_at_limit() {
        let projects = vec![
            proj("stopped-unpinned", false),
            proj("stopped-pinned-1", true),
            proj("active-unpinned", false),
            proj("active-pinned", true),
            proj("stopped-pinned-2", true),
            proj("stopped-pinned-3", true),
            proj("stopped-pinned-4", true),
            proj("stopped-pinned-5", true),
            proj("stopped-pinned-6", true),
            proj("stopped-pinned-7", true),
        ];

        let (selected, active_count) = select_tray_projects(&projects, |id| id.starts_with("active"));
        assert_eq!(active_count, 2);
        assert_eq!(selected.len(), MAX_TRAY_PROJECTS);
        assert_eq!(selected[0], (projects[3].clone(), true)); // active-pinned first
        assert_eq!(selected[1], (projects[2].clone(), true)); // active-unpinned second
        assert_eq!(selected[2], (projects[1].clone(), false)); // stopped-pinned next
        assert!(selected.iter().all(|(p, _)| p.id != "stopped-unpinned"));
    }
}
