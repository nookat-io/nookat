use crate::entities::TerminalSetup;
use crate::services::engine::{
    connect_terminal_to_docker_tools, disconnect_terminal_from_docker_tools, read_terminal_setup,
};
use tracing::{debug, info, instrument};

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn get_terminal_setup() -> Result<TerminalSetup, String> {
    debug!("Reading the terminal setup");
    read_terminal_setup()
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn connect_terminal() -> Result<TerminalSetup, String> {
    info!("Connecting the terminal to the Docker tools");
    connect_terminal_to_docker_tools()
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn disconnect_terminal() -> Result<TerminalSetup, String> {
    info!("Disconnecting the terminal from the Docker tools");
    disconnect_terminal_from_docker_tools()
}
