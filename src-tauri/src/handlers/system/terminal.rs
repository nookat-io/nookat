use crate::entities::TerminalSetup;
use crate::services::engine::{
    connect_terminal_to_nookat_engine, disconnect_terminal_from_nookat_engine, read_terminal_setup,
};
use tauri::AppHandle;
use tracing::{debug, info, instrument};

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn get_terminal_setup(app: AppHandle) -> Result<Option<TerminalSetup>, String> {
    debug!("Reading the terminal setup");
    read_terminal_setup(&app).await
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn connect_terminal(app: AppHandle) -> Result<(), String> {
    info!("Connecting the terminal to Nookat Engine");
    connect_terminal_to_nookat_engine(&app).await
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn disconnect_terminal(app: AppHandle) -> Result<(), String> {
    info!("Disconnecting the terminal from Nookat Engine");
    disconnect_terminal_from_nookat_engine(&app).await
}
