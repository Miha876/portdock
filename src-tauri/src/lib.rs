mod commands;
mod config;
mod detect;
mod error;
mod events;
mod platform;
mod radar;
mod runtime;
mod state;
mod static_server;
mod sys;

use config::ConfigStore;
use state::AppState;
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
            let runtime = runtime::Runtime::new(emitter.clone(), sys.clone());
            runtime.spawn_stats_loop();
            let rt2 = runtime.clone();
            let radar = radar::Radar::new(sys, Arc::new(move || rt2.managed_ports()));
            radar.spawn_loop(store.clone(), emitter);
            // Auto-start projects flagged in the library.
            for p in store.projects().into_iter().filter(|p| p.auto_start) {
                let rt = runtime.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = rt.start(&p).await;
                });
            }
            app.manage(AppState { store, radar, runtime });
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
            commands::runtime::start_project,
            commands::runtime::stop_project,
            commands::runtime::restart_project,
            commands::runtime::list_runtime,
            commands::runtime::get_logs,
            commands::runtime::clear_logs,
            commands::runtime::open_in_browser,
            commands::runtime::open_folder,
        ])
        .build(tauri::generate_context!())
        .expect("error while building PortDock")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                // Kill every child process tree before leaving.
                app.state::<AppState>().runtime.stop_all_blocking();
            }
        });
}

