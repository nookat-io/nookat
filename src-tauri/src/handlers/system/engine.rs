use crate::entities::{
    BinaryInstallPlan, ColimaVm, ColimaVmSettingsChanges, ConnectedEngine, EngineChoice,
    EngineLicense, EngineOptions, EngineRemoval, EngineSetup, EngineStatus,
};
use crate::services::engine::{
    binary_install_plan, describe_connected_engine, engine_licenses, is_managed_colima_available,
    managed_colima_endpoint, read_colima_vm, read_engine_options, remove_engine_of_nookat,
    reset_engine_of_nookat, restart_colima_vm, start_colima_vm, start_nookat_engine_setup,
    stop_colima_vm, stop_engine_not_in_use, use_colima_docker_context, COLIMA_MANAGED,
};
use crate::state::{CurrentEngineSetup, SharedEngineState};
use tauri::State;
use tracing::{debug, info, instrument};

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn engine_status(state: State<'_, SharedEngineState>) -> Result<EngineStatus, String> {
    debug!("Getting engine status");

    let engine = state.get_engine().await?;
    let status = engine.engine_status.clone();
    debug!("Engine status: {:?}", status);
    Ok(status)
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn get_connected_engine(
    state: State<'_, SharedEngineState>,
) -> Result<Option<ConnectedEngine>, String> {
    debug!("Describing the connected engine");

    let engine = state.get_engine().await?;
    let (Some(docker), Some(endpoint)) = (engine.docker.as_ref(), engine.endpoint.as_deref())
    else {
        return Ok(None);
    };
    let info = docker
        .info()
        .await
        .map_err(|e| format!("Failed to get Docker info: {}", e))?;
    Ok(Some(describe_connected_engine(
        endpoint,
        info.operating_system.as_deref(),
        info.name.as_deref(),
        managed_colima_endpoint().as_deref(),
    )))
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn get_engine_options(
    app: tauri::AppHandle,
    state: State<'_, SharedEngineState>,
) -> Result<Option<EngineOptions>, String> {
    debug!("Describing both engines");
    let connected = state.connected_engine().await;
    read_engine_options(&app, connected.as_deref()).await
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn stop_unused_engine(
    app: tauri::AppHandle,
    setup: State<'_, CurrentEngineSetup>,
    engine: EngineChoice,
) -> Result<(), String> {
    info!("Stopping the unused engine: {:?}", engine);
    stop_engine_not_in_use(&app, setup.inner(), engine).await
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn set_up_nookat_engine(
    app: tauri::AppHandle,
    current: State<'_, CurrentEngineSetup>,
) -> Result<EngineSetup, String> {
    info!("Setting up Nookat Engine");
    start_nookat_engine_setup(&app, current.inner()).await
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn reset_nookat_engine(
    app: tauri::AppHandle,
    current: State<'_, CurrentEngineSetup>,
) -> Result<EngineSetup, String> {
    info!("Resetting Nookat Engine");
    reset_engine_of_nookat(&app, current.inner()).await
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn remove_nookat_engine(
    app: tauri::AppHandle,
    current: State<'_, CurrentEngineSetup>,
) -> Result<EngineRemoval, String> {
    info!("Removing Nookat Engine");
    remove_engine_of_nookat(&app, current.inner()).await
}

#[tauri::command]
#[instrument(skip_all)]
pub fn get_engine_setup(current: State<'_, CurrentEngineSetup>) -> Option<EngineSetup> {
    debug!("Reading the state of the Nookat Engine setup");
    current.current()
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn get_binary_install_plan(app: tauri::AppHandle) -> Result<BinaryInstallPlan, String> {
    debug!("Describing the binary installation");
    binary_install_plan(&app).await
}

#[tauri::command]
#[instrument(skip_all)]
pub fn get_engine_licenses() -> Vec<EngineLicense> {
    debug!("Listing the licenses of the programs in Nookat Engine");
    engine_licenses()
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn use_colima_docker_context_command(
    app: tauri::AppHandle,
    state: State<'_, SharedEngineState>,
) -> Result<(), String> {
    info!("Switching the Docker CLI to the Colima context");
    let switched = use_colima_docker_context(&app).await;
    state.forget_connection().await;
    switched
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn get_colima_vm(app: tauri::AppHandle) -> Result<ColimaVm, String> {
    debug!("Reading the Colima VM profile");
    read_colima_vm(&app).await
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn start_colima_vm_command(
    app: tauri::AppHandle,
    state: State<'_, SharedEngineState>,
    setup: State<'_, CurrentEngineSetup>,
    changes: ColimaVmSettingsChanges,
) -> Result<(), String> {
    info!("Starting Colima VM with changes: {:?}", changes);
    let started = start_colima_vm(&app, setup.inner(), changes).await;
    state.forget_connection().await;
    started
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn stop_colima_vm_command(
    app: tauri::AppHandle,
    state: State<'_, SharedEngineState>,
) -> Result<(), String> {
    info!("Stopping Colima VM");
    let stopped = stop_colima_vm(&app).await;
    state.forget_connection().await;
    stopped
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn restart_colima_vm_command(
    app: tauri::AppHandle,
    state: State<'_, SharedEngineState>,
    setup: State<'_, CurrentEngineSetup>,
    changes: ColimaVmSettingsChanges,
) -> Result<(), String> {
    info!("Restarting Colima VM with changes: {:?}", changes);
    let restarted = restart_colima_vm(&app, setup.inner(), changes).await;
    state.forget_connection().await;
    restarted
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn check_colima_availability(app: tauri::AppHandle) -> Result<bool, String> {
    info!("Checking Colima availability");
    is_managed_colima_available(&app).await
}

#[tauri::command]
#[instrument(skip_all)]
pub fn is_colima_supported() -> bool {
    debug!("Colima supported on this platform: {}", COLIMA_MANAGED);
    COLIMA_MANAGED
}

#[tauri::command]
#[instrument(skip_all)]
pub fn operating_system() -> &'static str {
    std::env::consts::OS
}
