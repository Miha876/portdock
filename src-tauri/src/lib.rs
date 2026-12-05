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
mod thumbs;
mod tray;

use config::ConfigStore;
use state::AppState;
use std::sync::Arc;
use std::time::Duration;
use tauri::{Emitter, Manager};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| tray::show_main(app)))
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let cache_dir = app.path().app_cache_dir()?;
            let store = Arc::new(ConfigStore::load(data_dir.join("config.json"))?);

            let h = app.handle().clone();
            let base: events::Emitter = Arc::new(move |name, payload| {
                let _ = h.emit(name, payload);
            });
            let thumbs = thumbs::Thumbs::new(cache_dir.join("thumbs"), store.clone(), base.clone())?;

            // Wrap the plain emitter: new "ready" projects get a thumbnail, status changes refresh the tray.
            let (h, th, st) = (app.handle().clone(), thumbs.clone(), store.clone());
            let emitter: events::Emitter = Arc::new(move |name, payload| {
                let _ = h.emit(name, payload.clone());
                match name {
                    "runtime://ready" if st.settings().auto_thumbnail => {
                        if let (Some(id), Some(port)) = (payload["id"].as_str(), payload["port"].as_u64()) {
                            th.capture_later(id.to_string(), port as u16, Duration::from_millis(1500));
                        }
                    }
                    "runtime://status" => tray::refresh(&h),
                    _ => {}
                }
            });

            let start_minimized =
                store.settings().start_minimized || std::env::args().any(|a| a == "--minimized");

            let sys = Arc::new(sys::SharedSys::new());
            let runtime = runtime::Runtime::new(emitter.clone(), sys.clone());
            runtime.spawn_stats_loop();
            let rt2 = runtime.clone();
            let radar = radar::Radar::new(sys, Arc::new(move || rt2.managed_ports()));
            if start_minimized {
                radar.set_mode(radar::RadarMode::Paused);
            }
            radar.spawn_loop(store.clone(), emitter);
            app.manage(AppState { store: store.clone(), radar, runtime: runtime.clone(), thumbs });

            tray::build(app.handle())?;

            if let Some(w) = app.get_webview_window("main") {
                let (h, w2, st) = (app.handle().clone(), w.clone(), store.clone());
                w.on_window_event(move |e| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                        if st.settings().minimize_to_tray {
                            api.prevent_close();
                            let _ = w2.hide();
                            h.state::<AppState>().radar.set_mode(radar::RadarMode::Paused);
                            tray::refresh(&h);
                        }
                    }
                });
                if !start_minimized {
                    let _ = w.show();
                }
            }

            for p in store.projects().into_iter().filter(|p| p.auto_start) {
                let rt = runtime.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = rt.start(&p).await;
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::projects::list_projects,
            commands::projects::detect_project,
            commands::projects::node_command_for_script,
            commands::projects::add_project,
            commands::projects::update_project,
            commands::projects::toggle_project_pin,
            commands::projects::delete_project,
            commands::projects::delete_project_from_disk,
            commands::projects::suggest_free_port,
            commands::projects::get_settings,
            commands::projects::set_settings,
            commands::stacks::list_stacks,
            commands::stacks::add_stack,
            commands::stacks::update_stack,
            commands::stacks::delete_stack,
            commands::stacks::start_stack,
            commands::stacks::stop_stack,
            commands::radar::scan_ports_now,
            commands::radar::get_radar,
            commands::radar::set_radar_mode,
            commands::radar::kill_port_process,
            commands::radar::import_radar_entry,
            commands::runtime::start_project,
            commands::runtime::stop_project,
            commands::runtime::stop_all_projects,
            commands::runtime::restart_project,
            commands::runtime::takeover_project,
            commands::runtime::get_app_info,
            commands::runtime::get_lan_ip,
            commands::runtime::list_runtime,
            commands::runtime::get_logs,
            commands::runtime::clear_logs,
            commands::runtime::open_in_browser,
            commands::runtime::open_folder,
            commands::runtime::open_in_editor,
            commands::runtime::open_in_terminal,
            commands::thumbs::list_thumbnails,
            commands::thumbs::refresh_thumbnail,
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
