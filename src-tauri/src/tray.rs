//! System tray: quick project list, show/hide, quit.

use crate::state::AppState;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

const TRAY_ID: &str = "main";

struct TrayStrings {
    show: &'static str,
    running: &'static str,
    stop: &'static str,
    restart: &'static str,
    open_browser: &'static str,
    start: &'static str,
    open_folder: &'static str,
    no_projects: &'static str,
    quit: &'static str,
}

const EN: TrayStrings = TrayStrings {
    show: "Show PortDock",
    running: "  (running)",
    stop: "Stop",
    restart: "Restart",
    open_browser: "Open in browser",
    start: "Start",
    open_folder: "Open folder",
    no_projects: "No projects yet",
    quit: "Quit PortDock",
};

const RU: TrayStrings = TrayStrings {
    show: "Показать PortDock",
    running: "  (работает)",
    stop: "Остановить",
    restart: "Перезапустить",
    open_browser: "Открыть в браузере",
    start: "Запустить",
    open_folder: "Открыть папку",
    no_projects: "Проектов пока нет",
    quit: "Выйти из PortDock",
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

fn make_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let t = strings(app);
    let menu = Menu::new(app)?;
    menu.append(&item(app, "show", t.show)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;

    let projects = app.try_state::<AppState>().map(|s| (s.store.projects(), s.runtime.clone()));
    match projects {
        Some((list, runtime)) if !list.is_empty() => {
            for p in list {
                let active = runtime.is_active(&p.id);
                let label = format!("{}  :{}{}", p.name, p.port, if active { t.running } else { "" });
                let sub = Submenu::new(app, label, true)?;
                if active {
                    sub.append(&item(app, format!("stop:{}", p.id), t.stop)?)?;
                    sub.append(&item(app, format!("restart:{}", p.id), t.restart)?)?;
                    sub.append(&item(app, format!("browser:{}", p.id), t.open_browser)?)?;
                } else {
                    sub.append(&item(app, format!("start:{}", p.id), t.start)?)?;
                }
                sub.append(&item(app, format!("folder:{}", p.id), t.open_folder)?)?;
                menu.append(&sub)?;
            }
        }
        _ => menu.append(&MenuItem::with_id(app, "none", t.no_projects, false, None::<&str>)?)?,
    }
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

/// Rebuild the menu after projects or run states change.
pub fn refresh(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(TRAY_ID), make_menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}

fn handle_menu(app: &AppHandle, id: &str) {
    let (action, arg) = id.split_once(':').unwrap_or((id, ""));
    match action {
        "show" => show_main(app),
        "quit" => app.exit(0),
        "start" | "stop" | "restart" | "browser" | "folder" => {
            let app = app.clone();
            let arg = arg.to_string();
            let action = action.to_string();
            tauri::async_runtime::spawn(async move {
                let state = app.state::<AppState>();
                let res = async {
                    let p = state.store.get(&arg)?;
                    match action.as_str() {
                        "start" => state.runtime.start(&p).await,
                        "stop" => state.runtime.stop(&p.id).await,
                        "restart" => state.runtime.restart(&p).await,
                        "browser" => crate::platform::open_path_or_url(&format!("http://localhost:{}", p.port)),
                        _ => crate::platform::open_path_or_url(&p.path),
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
