mod entities;
mod handlers;
pub mod sentry;
mod services;
mod state;

use crate::handlers::{
    bulk_force_remove_containers, bulk_pause_containers, bulk_remove_containers,
    bulk_remove_networks, bulk_remove_volumes, bulk_restart_containers, bulk_start_containers,
    bulk_stop_containers, bulk_unpause_containers, cancel_image_pull, check_colima_availability,
    connect_terminal, container_logs, create_container, create_network, delete_image,
    disconnect_terminal, engine_status, fetch_image_tag, fetch_image_tags, force_remove_container,
    get_binary_install_plan, get_colima_vm, get_config, get_connected_engine, get_docker_info,
    get_engine_licenses, get_engine_options, get_engine_setup, get_engine_state, get_language,
    get_terminal_setup, get_theme, get_unreadable_config_backup, get_volume_sizes, inspect_volume,
    is_colima_supported, list_containers, list_images, list_networks, list_volumes, open_terminal,
    operating_system, pause_container, prune_containers, prune_images, prune_volumes, pull_image,
    remove_container, remove_network, remove_nookat_engine, remove_volume, reset_nookat_engine,
    restart_app, restart_colima_vm_command, restart_container, save_container_logs,
    search_docker_hub, set_up_nookat_engine, start_colima_vm_command, start_container,
    start_engine_state_monitoring, stop_colima_vm_command, stop_container, stop_unused_engine,
    unpause_container, update_engine_choice, update_language, update_last_update_check,
    update_sidebar_collapsed, update_startup_settings, update_telemetry_settings, update_theme,
    use_colima_docker_context_command,
};
use crate::sentry::flush_sentry;
use crate::services::ConfigService;
use crate::state::{CurrentEngineSetup, RunningPulls, SharedEngineState};
use tauri::{
    include_image,
    menu::{MenuBuilder, MenuItem},
    tray::TrayIconBuilder,
    App, AppHandle, Emitter, Manager, RunEvent, Window, WindowEvent,
};
use tracing::{info, instrument, warn};

const MAIN_WINDOW_LABEL: &str = "main";
const MAIN_WINDOW_VISIBILITY_EVENT: &str = "main-window-visibility";

#[instrument(skip_all, err)]
fn show_main_window(app: &AppHandle) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Regular)?;
    let window = app
        .get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or(tauri::Error::WindowNotFound)?;
    window.unminimize()?;
    window.show()?;
    announce_main_window_visibility(app, true);
    window.set_focus()
}

#[instrument(skip_all, err)]
fn hide_to_tray(window: &Window) -> tauri::Result<()> {
    window.hide()?;
    announce_main_window_visibility(window.app_handle(), false);
    #[cfg(target_os = "macos")]
    window
        .app_handle()
        .set_activation_policy(tauri::ActivationPolicy::Accessory)?;
    Ok(())
}

fn announce_main_window_visibility(app: &AppHandle, visible: bool) {
    if let Err(e) = app.emit(MAIN_WINDOW_VISIBILITY_EVENT, visible) {
        warn!("Failed to announce the main window visibility: {}", e);
    }
}

fn closes_to_tray() -> bool {
    ConfigService::get_config().is_ok_and(|config| config.startup.minimize_to_tray)
}

fn shut_down() {
    info!("Shutting down, flushing crash reports");
    flush_sentry();
}

#[cfg(target_os = "macos")]
fn on_run_event(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::Reopen { .. } => {
            let _ = show_main_window(app);
        }
        RunEvent::Exit => shut_down(),
        _ => {}
    }
}

#[cfg(not(target_os = "macos"))]
fn on_run_event(_app: &AppHandle, event: RunEvent) {
    if let RunEvent::Exit = event {
        shut_down();
    }
}

#[instrument(skip_all)]
fn build_tray(app: &mut App) -> Result<(), String> {
    let show_item = MenuItem::with_id(app, "open", "Open", true, None::<&str>)
        .map_err(|e| format!("Failed to create show menu item: {}", e))?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)
        .map_err(|e| format!("Failed to create quit menu item: {}", e))?;

    let menu = MenuBuilder::new(app)
        .item(&show_item)
        .item(&quit_item)
        .build()
        .map_err(|e| format!("Failed to build tray menu: {}", e))?;

    let _tray_icon = TrayIconBuilder::with_id("tray")
        .icon(include_image!("icons/tray.png"))
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => {
                let _ = show_main_window(app);
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .build(app)
        .map_err(|e| format!("Failed to build tray icon: {}", e))?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_config,
            get_unreadable_config_backup,
            get_theme,
            update_theme,
            get_language,
            update_language,
            update_telemetry_settings,
            update_startup_settings,
            update_engine_choice,
            update_sidebar_collapsed,
            update_last_update_check,
            list_containers,
            create_container,
            start_container,
            stop_container,
            pause_container,
            unpause_container,
            restart_container,
            bulk_start_containers,
            bulk_stop_containers,
            bulk_pause_containers,
            bulk_unpause_containers,
            bulk_restart_containers,
            bulk_remove_containers,
            bulk_force_remove_containers,
            open_terminal,
            container_logs,
            save_container_logs,
            remove_container,
            force_remove_container,
            prune_containers,
            list_images,
            prune_images,
            delete_image,
            pull_image,
            cancel_image_pull,
            search_docker_hub,
            fetch_image_tags,
            fetch_image_tag,
            list_networks,
            create_network,
            remove_network,
            bulk_remove_networks,
            list_volumes,
            get_volume_sizes,
            remove_volume,
            bulk_remove_volumes,
            inspect_volume,
            prune_volumes,
            restart_app,
            get_docker_info,
            engine_status,
            get_connected_engine,
            get_engine_options,
            stop_unused_engine,
            get_engine_state,
            start_engine_state_monitoring,
            check_colima_availability,
            is_colima_supported,
            operating_system,
            set_up_nookat_engine,
            reset_nookat_engine,
            remove_nookat_engine,
            get_engine_setup,
            get_colima_vm,
            get_binary_install_plan,
            get_engine_licenses,
            start_colima_vm_command,
            stop_colima_vm_command,
            restart_colima_vm_command,
            use_colima_docker_context_command,
            get_terminal_setup,
            connect_terminal,
            disconnect_terminal,
        ])
        .setup(|app| {
            let engine_state = SharedEngineState::new(app.app_handle().clone());
            app.manage(engine_state);
            app.manage(RunningPulls::default());
            app.manage(CurrentEngineSetup::default());
            Ok(build_tray(app)?)
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if closes_to_tray() && hide_to_tray(window).is_ok() {
                    api.prevent_close();
                } else {
                    window.app_handle().exit(0);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(on_run_event);
}
