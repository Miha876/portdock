//! System tray: quick project list, show/hide, quit.

use crate::state::AppState;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

const TRAY_ID: &str = "main";

fn item(app: &AppHandle, id: impl Into<String>, text: &str) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, id.into(), text, true, None::<&str>)
}

fn make_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    menu.append(&item(app, "show", "Show PortDock")?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;

    let projects = app.try_state::<AppState>().map(|s| (s.store.projects(), s.runtime.clone()));
    match projects {
        Some((list, runtime)) if !list.is_empty() => {
            for p in list {
                let active = runtime.is_active(&p.id);
                let label = format!("{}  :{}{}", p.name, p.port, if active { "  (running)" } else { "" });
                let sub = Submenu::new(app, label, true)?;
                if active {
                    sub.append(&item(app, format!("stop:{}", p.id), "Stop")?)?;
                    sub.append(&item(app, format!("restart:{}", p.id), "Restart")?)?;
                    sub.append(&item(app, format!("browser:{}", p.id), "Open in browser")?)?;
                } else {
                    sub.append(&item(app, format!("start:{}", p.id), "Start")?)?;
                }
                sub.append(&item(app, format!("folder:{}", p.id), "Open folder")?)?;
                menu.append(&sub)?;
            }
        }
        _ => menu.append(&MenuItem::with_id(app, "none", "No projects yet", false, None::<&str>)?)?,
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&item(app, "quit", "Quit PortDock")?)?;
    Ok(menu)
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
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
