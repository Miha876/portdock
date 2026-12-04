mod commands;
mod config;
mod detect;
mod error;
mod events;
mod platform;
mod radar;
mod state;
mod sys;

use config::ConfigStore;
use state::AppState;
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{Emitter, Manager};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let store = Arc::new(ConfigStore::load(dir.join("config.json"))?);
            let handle = app.handle().clone();
            let emitter: events::Emitter = Arc::new(move |name, payload| {
                let _ = handle.emit(name, payload);
            });
            let sys = Arc::new(sys::SharedSys::new());
            let radar = radar::Radar::new(sys, Arc::new(|| HashMap::new()));
            radar.spawn_loop(store.clone(), emitter);
            app.manage(AppState { store, radar });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::projects::list_projects,
            commands::projects::detect_project,
            commands::projects::node_command_for_script,
            commands::projects::add_project,
            commands::projects::update_project,
            commands::projects::delete_project,
            commands::projects::suggest_free_port,
            commands::projects::get_settings,
            commands::projects::set_settings,
            commands::radar::scan_ports_now,
            commands::radar::get_radar,
            commands::radar::kill_port_process,
            commands::radar::import_radar_entry,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PortDock");
}
