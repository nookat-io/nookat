use crate::entities::{
    BinaryInstallPlan, ColimaVm, ColimaVmSettingsChanges, EngineSetup, InstallationMethod,
    TerminalSetup,
};
use crate::services::engine::{colima_unmanaged, InstalledColima};
use crate::state::CurrentEngineSetup;
use tauri::AppHandle;
use tracing::instrument;

pub fn managed_colima_endpoint() -> Option<String> {
    None
}

pub fn chosen_nookat_engine_endpoint() -> Option<String> {
    None
}

pub async fn installed_managed_colima(_app: &AppHandle) -> Result<Option<InstalledColima>, String> {
    Ok(None)
}

#[instrument(skip_all, err)]
pub async fn is_managed_colima_available(_app: &AppHandle) -> Result<bool, String> {
    Ok(false)
}

#[instrument(skip_all, err)]
pub async fn install_colima(_app: &AppHandle, _method: InstallationMethod) -> Result<(), String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn start_nookat_engine_setup(
    _app: &AppHandle,
    _current: &CurrentEngineSetup,
) -> Result<EngineSetup, String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn read_colima_vm(_app: &AppHandle) -> Result<ColimaVm, String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn start_colima_vm(
    _app: &AppHandle,
    _changes: ColimaVmSettingsChanges,
) -> Result<(), String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn stop_colima_vm(_app: &AppHandle) -> Result<(), String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn restart_colima_vm(
    _app: &AppHandle,
    _changes: ColimaVmSettingsChanges,
) -> Result<(), String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn binary_install_plan(_app: &AppHandle) -> Result<BinaryInstallPlan, String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn use_colima_docker_context(_app: &AppHandle) -> Result<(), String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub fn read_terminal_setup() -> Result<TerminalSetup, String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub fn connect_terminal_to_docker_tools() -> Result<TerminalSetup, String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub fn disconnect_terminal_from_docker_tools() -> Result<TerminalSetup, String> {
    colima_unmanaged()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_terminal_commands_answer_like_the_other_macos_only_commands() {
        for answer in [
            read_terminal_setup(),
            connect_terminal_to_docker_tools(),
            disconnect_terminal_from_docker_tools(),
        ] {
            assert_eq!(answer, colima_unmanaged());
        }
    }
}
