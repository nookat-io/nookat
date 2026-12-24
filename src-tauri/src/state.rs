use crate::entities::{
    Engine, EngineSetup, EngineSetupStatus, EngineStatusHistory, EngineTimeline,
};
use crate::services::engine;
use chrono::Utc;
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
#[cfg(any(target_os = "macos", test))]
use tokio::sync::MutexGuard;
use tokio::sync::{futures::Notified, Mutex, Notify};
use tracing::{debug, instrument, warn};

const ENGINE_CONNECTED_EVENT: &str = "engine-connected";

#[derive(Clone)]
pub struct SharedEngineState {
    engine: Arc<Mutex<Option<Arc<Engine>>>>,
    status_history: Arc<std::sync::Mutex<EngineStatusHistory>>,
    connection_forgotten: Arc<Notify>,
    app_handle: Arc<AppHandle>,
}

impl SharedEngineState {
    pub fn new(app_handle: AppHandle) -> Self {
        Self {
            engine: Arc::new(Mutex::new(None)),
            status_history: Arc::new(std::sync::Mutex::new(EngineStatusHistory::starting_at(
                Utc::now(),
            ))),
            connection_forgotten: Arc::new(Notify::new()),
            app_handle: Arc::new(app_handle),
        }
    }

    #[instrument(skip_all, err)]
    pub async fn get_engine(&self) -> Result<Arc<Engine>, String> {
        debug!("Getting engine");

        if let Some(engine) = engine_to_keep(&*self.engine.lock().await, self.setup_runs()) {
            debug!("Keeping the known engine, no search is needed");
            self.record_status_of(&engine);
            return Ok(engine);
        }

        debug!("Creating new engine instance");
        let new_engine = Arc::new(engine::create_engine(&self.app_handle).await?);

        let mut cached_engine = self.engine.lock().await;
        if let Some(engine) = engine_to_keep(&cached_engine, self.setup_runs()) {
            debug!("Another task connected or a setup began meanwhile, keeping the known engine");
            self.record_status_of(&engine);
            return Ok(engine);
        }

        debug!("Caching newly created engine instance");
        *cached_engine = Some(new_engine.clone());
        self.record_status_of(&new_engine);
        drop(cached_engine);

        if new_engine.is_running() {
            self.announce_connection();
        }

        Ok(new_engine)
    }

    fn setup_runs(&self) -> bool {
        self.app_handle
            .try_state::<CurrentEngineSetup>()
            .is_some_and(|setup| setup.running().is_some())
    }

    pub fn engine_timeline(&self) -> EngineTimeline {
        self.status_history().timeline()
    }

    fn record_status_of(&self, engine: &Engine) {
        self.status_history()
            .record(&engine.engine_status, Utc::now());
    }

    fn status_history(&self) -> std::sync::MutexGuard<'_, EngineStatusHistory> {
        self.status_history
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn announce_connection(&self) {
        if let Err(e) = self.app_handle.emit(ENGINE_CONNECTED_EVENT, ()) {
            warn!("Failed to announce the engine connection: {}", e);
        }
    }

    #[instrument(skip_all)]
    pub async fn forget_connection(&self) {
        debug!("Forgetting the engine connection, the next request reconnects");
        *self.engine.lock().await = None;
        self.connection_forgotten.notify_waiters();
    }

    pub fn connection_forgotten(&self) -> Notified<'_> {
        self.connection_forgotten.notified()
    }
}

fn engine_to_keep(known: &Option<Arc<Engine>>, setup_runs: bool) -> Option<Arc<Engine>> {
    known
        .as_ref()
        .filter(|engine| engine.is_running() || setup_runs)
        .cloned()
}

#[derive(Default)]
pub struct RunningPulls {
    pulls: std::sync::Mutex<HashMap<String, Arc<Notify>>>,
}

impl RunningPulls {
    pub fn register(&self, pull_id: &str) -> RunningPull<'_> {
        let cancel = Arc::new(Notify::new());
        self.running()
            .insert(pull_id.to_string(), Arc::clone(&cancel));
        RunningPull {
            pulls: self,
            pull_id: pull_id.to_string(),
            cancel,
        }
    }

    pub fn cancel(&self, pull_id: &str) -> bool {
        let Some(cancel) = self.running().remove(pull_id) else {
            return false;
        };
        cancel.notify_one();
        true
    }

    fn running(&self) -> std::sync::MutexGuard<'_, HashMap<String, Arc<Notify>>> {
        self.pulls
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

pub struct RunningPull<'a> {
    pulls: &'a RunningPulls,
    pull_id: String,
    cancel: Arc<Notify>,
}

impl RunningPull<'_> {
    pub async fn cancelled(&self) {
        self.cancel.notified().await
    }
}

impl Drop for RunningPull<'_> {
    fn drop(&mut self) {
        self.pulls.running().remove(&self.pull_id);
    }
}

#[derive(Clone, Default)]
pub struct CurrentEngineSetup {
    setup: Arc<std::sync::Mutex<Option<EngineSetup>>>,
    #[cfg(any(target_os = "macos", test))]
    latest_answer: Arc<Mutex<Option<EngineSetup>>>,
}

impl CurrentEngineSetup {
    pub fn current(&self) -> Option<EngineSetup> {
        self.lock().clone()
    }

    pub fn running(&self) -> Option<EngineSetup> {
        running_setup(&mut self.lock()).cloned()
    }

    pub fn forget_failure(&self) {
        self.lock()
            .take_if(|setup| setup.status == EngineSetupStatus::Failed);
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<EngineSetup>> {
        self.setup
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

#[cfg(any(target_os = "macos", test))]
impl CurrentEngineSetup {
    pub async fn answer_of_an_overlapping_call(&self) -> MutexGuard<'_, Option<EngineSetup>> {
        if let Ok(mut answer) = self.latest_answer.try_lock() {
            *answer = None;
            return answer;
        }
        self.latest_answer.lock().await
    }

    pub fn begin(&self, first_state: &EngineSetup) -> Result<(), EngineSetup> {
        let mut current = self.lock();
        if let Some(running) = running_setup(&mut current) {
            return Err(running.clone());
        }
        *current = Some(first_state.clone());
        Ok(())
    }

    pub fn update(&self, setup: &EngineSetup) {
        let is_complete = setup.status == EngineSetupStatus::Complete;
        *self.lock() = (!is_complete).then(|| setup.clone());
    }

    pub fn fail_if_running(&self, error: &str) -> Option<EngineSetup> {
        let mut current = self.lock();
        let running = running_setup(&mut current)?;
        running.fail(error);
        Some(running.clone())
    }
}

fn running_setup(current: &mut Option<EngineSetup>) -> Option<&mut EngineSetup> {
    current
        .as_mut()
        .filter(|setup| setup.status == EngineSetupStatus::Running)
}

#[cfg(test)]
mod tests {
    use super::{engine_to_keep, CurrentEngineSetup, RunningPulls};
    use crate::entities::{
        Engine, EngineSetup, EngineSetupStatus, EngineSetupStep, EngineUnreachable,
    };
    use bollard::Docker;
    use std::sync::Arc;
    use std::time::Duration;

    const WAIT: Duration = Duration::from_secs(1);

    #[tokio::test]
    async fn a_pull_cancelled_before_it_waits_still_sees_the_cancellation() {
        let pulls = RunningPulls::default();
        let pull = pulls.register("pull-1");

        assert!(pulls.cancel("pull-1"));

        tokio::time::timeout(WAIT, pull.cancelled())
            .await
            .expect("the pull should see its cancellation");
    }

    #[tokio::test]
    async fn cancelling_one_pull_leaves_the_others_running() {
        let pulls = RunningPulls::default();
        let _first = pulls.register("pull-1");
        let second = pulls.register("pull-2");

        assert!(pulls.cancel("pull-1"));

        assert!(
            tokio::time::timeout(Duration::from_millis(50), second.cancelled())
                .await
                .is_err()
        );
    }

    #[test]
    fn a_finished_or_unknown_pull_cannot_be_cancelled() {
        let pulls = RunningPulls::default();
        drop(pulls.register("pull-1"));

        assert!(!pulls.cancel("pull-1"));
        assert!(!pulls.cancel("never-started"));
    }

    #[test]
    fn an_unreachable_state_is_kept_only_while_a_setup_runs() {
        let unreachable = Some(Arc::new(Engine::unreachable(EngineUnreachable::NoEngine)));
        let setup = CurrentEngineSetup::default();
        let kept = || engine_to_keep(&unreachable, setup.running().is_some());
        assert!(kept().is_none());

        let first_state = EngineSetup::starting_at(EngineSetupStep::DownloadPrograms);
        assert_eq!(setup.begin(&first_state), Ok(()));
        assert!(kept().is_some_and(|engine| !engine.is_running()));

        setup.fail_if_running("no network");
        assert!(kept().is_none());
    }

    #[test]
    fn a_connected_engine_stays_connected_with_and_without_a_setup() {
        let endpoint = "tcp://127.0.0.1:2375";
        let docker = Docker::connect_with_host(endpoint).expect("valid endpoint");
        let connected = Some(Arc::new(Engine::running(docker, endpoint.to_string())));

        for setup_runs in [true, false] {
            assert!(engine_to_keep(&connected, setup_runs).is_some_and(|kept| kept.is_running()));
        }
    }

    #[test]
    fn without_a_known_engine_a_search_is_needed_even_while_a_setup_runs() {
        assert!(engine_to_keep(&None, true).is_none());
    }

    #[test]
    fn a_second_setup_does_not_begin_while_one_runs() {
        let current = CurrentEngineSetup::default();
        assert_eq!(current.current(), None);
        let first = EngineSetup::starting_at(EngineSetupStep::DownloadPrograms);
        let further = EngineSetup::starting_at(EngineSetupStep::StartVm);

        assert_eq!(current.begin(&first), Ok(()));
        current.update(&further);

        assert_eq!(current.begin(&first), Err(further.clone()));
        assert_eq!(current.current(), Some(further));
    }

    #[test]
    fn clicks_at_the_same_moment_start_one_setup() {
        let current = CurrentEngineSetup::default();
        let clicks: Vec<_> = (0..8)
            .map(|_| {
                let current = current.clone();
                std::thread::spawn(move || {
                    current.begin(&EngineSetup::starting_at(EngineSetupStep::DownloadPrograms))
                })
            })
            .collect();

        let started = clicks
            .into_iter()
            .filter_map(|click| click.join().unwrap().ok())
            .count();

        assert_eq!(started, 1);
    }

    #[test]
    fn a_failed_setup_stays_until_a_new_one_replaces_it() {
        let current = CurrentEngineSetup::default();
        let first = EngineSetup::starting_at(EngineSetupStep::InstallPrograms);
        assert_eq!(current.begin(&first), Ok(()));

        let failed = current.fail_if_running("no space").expect("a failed setup");
        assert_eq!(failed.status, EngineSetupStatus::Failed);
        assert_eq!(failed.step, EngineSetupStep::InstallPrograms);
        assert_eq!(current.current(), Some(failed));
        assert_eq!(current.fail_if_running("again"), None);

        let retry = EngineSetup::starting_at(EngineSetupStep::DownloadPrograms);
        assert_eq!(current.begin(&retry), Ok(()));
        assert_eq!(current.current(), Some(retry));
    }

    #[test]
    fn only_a_failed_setup_is_forgotten_on_request() {
        let current = CurrentEngineSetup::default();
        let setup = EngineSetup::starting_at(EngineSetupStep::DownloadImage);
        assert_eq!(current.begin(&setup), Ok(()));

        current.forget_failure();
        assert_eq!(current.current(), Some(setup));

        current.fail_if_running("no network");
        current.forget_failure();
        assert_eq!(current.current(), None);
    }

    #[test]
    fn a_completed_setup_is_forgotten() {
        let current = CurrentEngineSetup::default();
        let mut setup = EngineSetup::starting_at(EngineSetupStep::StartVm);
        assert_eq!(current.begin(&setup), Ok(()));
        setup.status = EngineSetupStatus::Complete;

        current.update(&setup);

        assert_eq!(current.current(), None);
        assert_eq!(current.fail_if_running("too late"), None);
    }
}
