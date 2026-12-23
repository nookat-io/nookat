pub mod engine;
pub mod terminal;

use crate::entities::DockerInfo;
use crate::services::engine_state_monitor::EngineStateMonitor;
use crate::state::SharedEngineState;
pub use engine::*;
use std::sync::Arc;
use tauri::State;
pub use terminal::*;
use tokio::sync::Mutex;
use tracing::{info, instrument};

static ENGINE_STATE_MONITOR: Mutex<Option<Arc<EngineStateMonitor>>> = Mutex::const_new(None);

#[tauri::command]
#[instrument(skip_all)]
pub async fn restart_app(app: tauri::AppHandle) {
    info!("Restarting to run the installed update");
    app.request_restart();
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn get_docker_info(
    state: State<'_, SharedEngineState>,
) -> Result<Option<DockerInfo>, String> {
    let engine = state.get_engine().await?;
    let Some(docker) = engine.docker.as_ref().filter(|_| engine.is_running()) else {
        return Ok(None);
    };

    let info = docker
        .info()
        .await
        .map_err(|e| format!("Failed to get Docker info: {}", e))?;
    let version = docker
        .version()
        .await
        .map_err(|e| format!("Failed to get Docker version: {}", e))?;
    Ok(Some(DockerInfo::from((info, version))))
}

pub(crate) async fn engine_state_monitor(
    app: &tauri::AppHandle,
    state: &SharedEngineState,
) -> Arc<EngineStateMonitor> {
    ENGINE_STATE_MONITOR
        .lock()
        .await
        .get_or_insert_with(|| {
            Arc::new(EngineStateMonitor::new(
                Arc::new(state.clone()),
                app.clone(),
            ))
        })
        .clone()
}

#[tauri::command]
#[instrument(skip_all, err)]
pub async fn start_engine_state_monitoring(
    app: tauri::AppHandle,
    state: State<'_, SharedEngineState>,
) -> Result<(), String> {
    engine_state_monitor(&app, state.inner())
        .await
        .start_monitoring()
        .await;
    Ok(())
}
