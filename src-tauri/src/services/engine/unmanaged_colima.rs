use crate::entities::{
    BinaryInstallPlan, ColimaVm, ColimaVmSettingsChanges, Engine, EngineChoice, EngineLicense,
    EngineOptions, EngineRemoval, EngineSetup, TerminalSetup,
};
use crate::services::engine::{colima_unmanaged, ColimaInstallation, InstalledColima};
use crate::state::CurrentEngineSetup;
use tauri::AppHandle;
use tracing::instrument;

pub fn managed_colima_endpoint() -> Option<String> {
    None
}

pub fn engine_choice() -> Option<EngineChoice> {
    Some(EngineChoice::DetectedEngine)
}

pub fn store_choice_if_undecided(_choice: EngineChoice) -> Result<(), String> {
    colima_unmanaged()
}

pub fn user_has_colima_profile() -> bool {
    false
}

pub fn is_setup_remembered() -> bool {
    false
}

pub fn remember_setup(_unfinished: bool) -> Result<(), String> {
    colima_unmanaged()
}

pub fn nookat_engine_endpoint() -> Option<String> {
    None
}

pub fn docker_context_before_nookat() -> Option<String> {
    None
}

pub async fn installed_managed_colima(_app: &AppHandle) -> Result<Option<InstalledColima>, String> {
    Ok(None)
}

pub async fn read_colima_installation(_app: &AppHandle) -> ColimaInstallation {
    ColimaInstallation::default()
}

#[instrument(skip_all, err)]
pub async fn read_engine_options(
    _app: &AppHandle,
    _connected: Option<&Engine>,
) -> Result<Option<EngineOptions>, String> {
    Ok(None)
}

#[instrument(skip_all, err)]
pub async fn stop_engine_not_in_use(
    _app: &AppHandle,
    _setup: &CurrentEngineSetup,
    _engine: EngineChoice,
) -> Result<(), String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn is_managed_colima_available(_app: &AppHandle) -> Result<bool, String> {
    Ok(false)
}

#[instrument(skip_all, err)]
pub async fn start_nookat_engine_setup(
    _app: &AppHandle,
    _current: &CurrentEngineSetup,
) -> Result<EngineSetup, String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn reset_engine_of_nookat(
    _app: &AppHandle,
    _current: &CurrentEngineSetup,
) -> Result<EngineSetup, String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn remove_engine_of_nookat(
    _app: &AppHandle,
    _current: &CurrentEngineSetup,
) -> Result<EngineRemoval, String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn read_colima_vm(_app: &AppHandle) -> Result<ColimaVm, String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn start_colima_vm(
    _app: &AppHandle,
    _setup: &CurrentEngineSetup,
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
    _setup: &CurrentEngineSetup,
    _changes: ColimaVmSettingsChanges,
) -> Result<(), String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn binary_install_plan(_app: &AppHandle) -> Result<BinaryInstallPlan, String> {
    colima_unmanaged()
}

#[instrument(skip_all)]
pub fn engine_licenses() -> Vec<EngineLicense> {
    Vec::new()
}

#[instrument(skip_all, err)]
pub async fn use_colima_docker_context(_app: &AppHandle) -> Result<(), String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn read_terminal_setup(_app: &AppHandle) -> Result<Option<TerminalSetup>, String> {
    Ok(None)
}

#[instrument(skip_all, err)]
pub async fn connect_terminal_to_nookat_engine(_app: &AppHandle) -> Result<(), String> {
    colima_unmanaged()
}

#[instrument(skip_all, err)]
pub async fn disconnect_terminal_from_nookat_engine(_app: &AppHandle) -> Result<(), String> {
    colima_unmanaged()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_no_licenses_where_nookat_engine_is_not_available() {
        assert_eq!(engine_licenses(), []);
    }
}
