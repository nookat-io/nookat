#[cfg(any(target_os = "macos", test))]
use crate::entities::EngineChoice;
use crate::entities::{
    Engine, EngineSetup, EngineSetupStatus, EngineStatusHistory, EngineTimeline,
};
use crate::services::engine;
use chrono::Utc;
use std::collections::HashMap;
use std::future::Future;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
#[cfg(any(target_os = "macos", test))]
use tokio::sync::watch;
use tokio::sync::{futures::Notified, Mutex, MutexGuard, Notify};
use tracing::{debug, instrument, warn};

const ENGINE_CONNECTED_EVENT: &str = "engine-connected";

#[cfg(any(target_os = "macos", test))]
const ENGINE_IS_BEING_SET_UP: &str = "Nookat Engine is being set up. Try again when it is ready.";
#[cfg(any(target_os = "macos", test))]
const ENGINE_IS_STARTING: &str = "Nookat Engine is starting. Try again when it runs.";
#[cfg(any(target_os = "macos", test))]
const ENGINE_IS_BEING_DELETED: &str = "Nookat Engine is being deleted, so it cannot start.";

#[derive(Clone)]
pub struct SharedEngineState {
    connection: Arc<EngineConnection>,
    app_handle: Arc<AppHandle>,
}

impl SharedEngineState {
    pub fn new(app_handle: AppHandle) -> Self {
        Self {
            connection: Arc::new(EngineConnection::new()),
            app_handle: Arc::new(app_handle),
        }
    }

    #[instrument(skip_all, err)]
    pub async fn get_engine(&self) -> Result<Arc<Engine>, String> {
        debug!("Getting engine");

        let found = self
            .connection
            .known_or_found_by(
                || engine::create_engine(&self.app_handle),
                || self.setup_runs(),
            )
            .await?;

        match found {
            FoundEngine::Known(engine) => Ok(engine),
            FoundEngine::New(engine) => {
                if engine.is_running() {
                    self.announce_connection();
                }
                Ok(engine)
            }
        }
    }

    pub async fn connected_engine(&self) -> Option<Arc<Engine>> {
        self.connection.connected_engine().await
    }

    fn setup_runs(&self) -> bool {
        self.app_handle
            .try_state::<CurrentEngineSetup>()
            .is_some_and(|setup| setup.running().is_some())
    }

    pub fn engine_timeline(&self) -> EngineTimeline {
        self.connection.status_history().timeline()
    }

    fn announce_connection(&self) {
        if let Err(e) = self.app_handle.emit(ENGINE_CONNECTED_EVENT, ()) {
            warn!("Failed to announce the engine connection: {}", e);
        }
    }

    #[instrument(skip_all)]
    pub async fn forget_connection(&self) {
        debug!("Forgetting the engine connection, the next request reconnects");
        self.connection
            .forget(|| engine::forget_unfinished_setup(&self.app_handle))
            .await;
    }

    pub fn connection_forgotten(&self) -> Notified<'_> {
        self.connection.forgotten.notified()
    }
}

#[derive(Default)]
struct KnownEngine {
    engine: Option<Arc<Engine>>,
    times_forgotten: u64,
}

enum FoundEngine {
    Known(Arc<Engine>),
    New(Arc<Engine>),
}

struct EngineConnection {
    known: Mutex<KnownEngine>,
    status_history: std::sync::Mutex<EngineStatusHistory>,
    forgotten: Notify,
}

impl EngineConnection {
    fn new() -> Self {
        Self {
            known: Mutex::default(),
            status_history: std::sync::Mutex::new(EngineStatusHistory::starting_at(Utc::now())),
            forgotten: Notify::new(),
        }
    }

    async fn known_or_found_by<Search>(
        &self,
        mut search: impl FnMut() -> Search,
        setup_runs: impl Fn() -> bool,
    ) -> Result<FoundEngine, String>
    where
        Search: Future<Output = Result<Engine, String>>,
    {
        loop {
            let known = self.known.lock().await;
            if let Some(engine) = engine_to_keep(&known.engine, setup_runs()) {
                debug!("Keeping the known engine, no search is needed");
                self.record_status_of(&engine);
                return Ok(FoundEngine::Known(engine));
            }
            let times_forgotten_before = known.times_forgotten;
            drop(known);

            debug!("Creating new engine instance");
            let found = search().await;

            let mut known = self.known.lock().await;
            if known.times_forgotten != times_forgotten_before {
                debug!("The connection was forgotten during the search, searching again");
                continue;
            }
            if let Some(engine) = engine_to_keep(&known.engine, setup_runs()) {
                debug!(
                    "Another task connected or a setup began meanwhile, keeping the known engine"
                );
                self.record_status_of(&engine);
                return Ok(FoundEngine::Known(engine));
            }

            debug!("Caching newly created engine instance");
            let engine = Arc::new(found?);
            known.engine = Some(engine.clone());
            self.record_status_of(&engine);
            return Ok(FoundEngine::New(engine));
        }
    }

    async fn connected_engine(&self) -> Option<Arc<Engine>> {
        let known = self.known.lock().await;
        known.engine.clone().filter(|engine| engine.is_running())
    }

    async fn forget(&self, when_connected: impl FnOnce()) {
        let mut known = self.known.lock().await;
        known.times_forgotten += 1;
        let forgotten = known.engine.take();
        if forgotten.is_some_and(|engine| engine.is_running()) {
            when_connected();
        }
        drop(known);
        self.forgotten.notify_waiters();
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
    requests: Arc<std::sync::Mutex<usize>>,
    engine_change: Arc<Mutex<()>>,
    #[cfg(any(target_os = "macos", test))]
    latest_answer: Arc<Mutex<Option<EngineSetup>>>,
    #[cfg(any(target_os = "macos", test))]
    vm_operations: Arc<watch::Sender<VmOperations>>,
}

#[cfg(any(target_os = "macos", test))]
#[derive(Default)]
struct VmOperations {
    starts: Vec<EngineChoice>,
    deletes_the_nookat_engine: bool,
}

#[cfg(any(target_os = "macos", test))]
impl VmOperations {
    fn begin_start(&mut self, engine: EngineChoice) -> bool {
        let can_start = engine != EngineChoice::NookatEngine || !self.deletes_the_nookat_engine;
        if can_start {
            self.starts.push(engine);
        }
        can_start
    }

    fn begin_deletion(&mut self) -> bool {
        let can_be_deleted = !self.starts.contains(&EngineChoice::NookatEngine);
        self.deletes_the_nookat_engine |= can_be_deleted;
        can_be_deleted
    }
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

    pub fn forget_unfinished(&self, forget_remembered: impl FnOnce()) {
        self.forget_failure();
        let requests = self.requests();
        if *requests == 0 && self.current().is_none() {
            forget_remembered();
        }
    }

    pub async fn exclude_other_engine_changes(&self) -> MutexGuard<'_, ()> {
        self.engine_change.lock().await
    }

    pub async fn switch_engine<Forgetting>(
        &self,
        store_choice: impl FnOnce(bool) -> Result<(), String>,
        forget_connection: impl FnOnce() -> Forgetting,
    ) -> Result<(), String>
    where
        Forgetting: Future<Output = ()>,
    {
        let _no_other_change = self.exclude_other_engine_changes().await;
        self.tell_whether_a_setup_goes_on(store_choice)?;
        self.forget_failure();
        forget_connection().await;
        Ok(())
    }

    fn tell_whether_a_setup_goes_on(
        &self,
        store_choice: impl FnOnce(bool) -> Result<(), String>,
    ) -> Result<(), String> {
        let requests = self.requests();
        store_choice(*requests > 0 || self.running().is_some())
    }

    #[cfg(any(target_os = "macos", test))]
    pub fn request(&self) -> RequestedEngineSetup {
        *self.requests() += 1;
        RequestedEngineSetup {
            current: self.clone(),
        }
    }

    fn requests(&self) -> std::sync::MutexGuard<'_, usize> {
        self.requests
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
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

    pub fn begin_vm_start(
        &self,
        read_engine_in_use: impl Fn() -> Result<EngineChoice, String>,
    ) -> Result<VmStart, String> {
        loop {
            let engine = read_engine_in_use()?;
            let begins = |operations: &mut VmOperations| operations.begin_start(engine);
            if !self.vm_operations.send_if_modified(begins) {
                return Err(ENGINE_IS_BEING_DELETED.to_string());
            }
            let start = VmStart {
                engine,
                vm_operations: Arc::clone(&self.vm_operations),
            };
            if read_engine_in_use()? == engine {
                return Ok(start);
            }
        }
    }

    pub fn vm_is_starting(&self, engine: EngineChoice) -> bool {
        self.vm_operations.borrow().starts.contains(&engine)
    }

    pub async fn vm_start_ended(&self, engine: EngineChoice) {
        let mut operations = self.vm_operations.subscribe();
        let _ = operations
            .wait_for(|operations| !operations.starts.contains(&engine))
            .await;
    }

    pub fn begin_vm_deletion(&self) -> Result<VmDeletion, String> {
        if self.running().is_some() {
            return Err(ENGINE_IS_BEING_SET_UP.to_string());
        }
        if !self
            .vm_operations
            .send_if_modified(VmOperations::begin_deletion)
        {
            return Err(ENGINE_IS_STARTING.to_string());
        }
        Ok(VmDeletion {
            vm_operations: Arc::clone(&self.vm_operations),
        })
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

#[cfg(any(target_os = "macos", test))]
pub struct RequestedEngineSetup {
    current: CurrentEngineSetup,
}

#[cfg(any(target_os = "macos", test))]
impl RequestedEngineSetup {
    pub fn current(&self) -> &CurrentEngineSetup {
        &self.current
    }
}

#[cfg(any(target_os = "macos", test))]
impl Drop for RequestedEngineSetup {
    fn drop(&mut self) {
        *self.current.requests() -= 1;
    }
}

#[cfg(any(target_os = "macos", test))]
pub struct VmStart {
    engine: EngineChoice,
    vm_operations: Arc<watch::Sender<VmOperations>>,
}

#[cfg(any(target_os = "macos", test))]
impl VmStart {
    pub fn engine(&self) -> EngineChoice {
        self.engine
    }
}

#[cfg(any(target_os = "macos", test))]
impl Drop for VmStart {
    fn drop(&mut self) {
        self.vm_operations
            .send_modify(|VmOperations { starts, .. }| {
                if let Some(ended) = starts.iter().position(|engine| *engine == self.engine) {
                    starts.swap_remove(ended);
                }
            });
    }
}

#[cfg(any(target_os = "macos", test))]
pub struct VmDeletion {
    vm_operations: Arc<watch::Sender<VmOperations>>,
}

#[cfg(any(target_os = "macos", test))]
impl Drop for VmDeletion {
    fn drop(&mut self) {
        self.vm_operations
            .send_modify(|operations| operations.deletes_the_nookat_engine = false);
    }
}

fn running_setup(current: &mut Option<EngineSetup>) -> Option<&mut EngineSetup> {
    current
        .as_mut()
        .filter(|setup| setup.status == EngineSetupStatus::Running)
}

#[cfg(test)]
mod tests {
    use super::{engine_to_keep, CurrentEngineSetup, EngineConnection, FoundEngine, RunningPulls};
    use crate::entities::{
        AppConfig, Engine, EngineChoice, EngineSetup, EngineSetupStatus, EngineSetupStep,
        EngineUnreachable,
    };
    use bollard::Docker;
    use std::cell::{Cell, RefCell};
    use std::collections::VecDeque;
    use std::sync::Arc;
    use std::time::Duration;

    const WAIT: Duration = Duration::from_secs(1);
    const OLD_ENGINE: &str = "tcp://127.0.0.1:2375";
    const NEW_ENGINE: &str = "tcp://127.0.0.1:2376";

    fn engine_at(endpoint: &str) -> Engine {
        let docker = Docker::connect_with_host(endpoint).expect("valid endpoint");
        Engine::running(docker, endpoint.to_string())
    }

    fn no_engine() -> Engine {
        Engine::unreachable(EngineUnreachable::NoEngine)
    }

    async fn find(connection: &EngineConnection, engine: Engine) {
        let engine = RefCell::new(Some(engine));
        connection
            .known_or_found_by(
                || std::future::ready(Ok(engine.take().expect("one search"))),
                || false,
            )
            .await
            .expect("a found engine");
    }

    async fn forgotten_during_the_first_search(
        results: [Result<Engine, String>; 2],
    ) -> (EngineConnection, Result<FoundEngine, String>, usize) {
        let connection = EngineConnection::new();
        let results = RefCell::new(VecDeque::from(results));
        let searches = Cell::new(0);

        let found = connection
            .known_or_found_by(
                || async {
                    let result = results.borrow_mut().pop_front().expect("two searches");
                    searches.set(searches.get() + 1);
                    if searches.get() == 1 {
                        connection.forget(|| {}).await;
                    }
                    result
                },
                || false,
            )
            .await;

        (connection, found, searches.get())
    }

    #[tokio::test]
    async fn a_search_from_before_the_connection_was_forgotten_is_dropped_and_repeated() {
        for stale in [
            Ok(engine_at(OLD_ENGINE)),
            Ok(no_engine()),
            Err("the old engine failed".to_string()),
        ] {
            let (connection, found, searches) =
                forgotten_during_the_first_search([stale, Ok(engine_at(NEW_ENGINE))]).await;

            assert_eq!(searches, 2);
            assert!(matches!(
                found,
                Ok(FoundEngine::New(engine)) if engine.endpoint.as_deref() == Some(NEW_ENGINE)
            ));
            let connected = connection.connected_engine().await.expect("a connection");
            assert_eq!(connected.endpoint.as_deref(), Some(NEW_ENGINE));
        }
    }

    #[tokio::test]
    async fn an_undisturbed_search_runs_once_and_its_engine_is_kept() {
        let connection = EngineConnection::new();
        find(&connection, engine_at(NEW_ENGINE)).await;

        let known = connection
            .known_or_found_by(
                || async { panic!("a connected engine is never searched for again") },
                || false,
            )
            .await;

        assert!(matches!(
            known,
            Ok(FoundEngine::Known(engine)) if engine.endpoint.as_deref() == Some(NEW_ENGINE)
        ));
    }

    #[tokio::test]
    async fn only_a_running_engine_counts_as_connected() {
        let connection = EngineConnection::new();
        assert!(connection.connected_engine().await.is_none());

        find(&connection, no_engine()).await;
        assert!(connection.connected_engine().await.is_none());

        find(&connection, engine_at(NEW_ENGINE)).await;
        assert!(connection.connected_engine().await.is_some());
    }

    fn failed_setup() -> CurrentEngineSetup {
        let setup = CurrentEngineSetup::default();
        let first_state = EngineSetup::starting_at(EngineSetupStep::DownloadPrograms);
        assert_eq!(setup.begin(&first_state), Ok(()));
        setup.fail_if_running("no network");
        setup
    }

    #[tokio::test]
    async fn a_failed_setup_is_forgotten_together_with_a_connected_engine() {
        let connection = EngineConnection::new();
        let setup = failed_setup();
        find(&connection, engine_at(OLD_ENGINE)).await;

        connection.forget(|| setup.forget_failure()).await;

        assert_eq!(setup.current(), None);
        assert!(connection.connected_engine().await.is_none());
    }

    #[tokio::test]
    async fn a_failed_setup_stays_when_no_engine_was_connected() {
        let connection = EngineConnection::new();
        let setup = failed_setup();

        connection.forget(|| setup.forget_failure()).await;
        assert!(setup.current().is_some());

        find(&connection, no_engine()).await;
        connection.forget(|| setup.forget_failure()).await;
        assert!(setup.current().is_some());
    }

    async fn switch(setup: &CurrentEngineSetup, connection: &EngineConnection) {
        setup
            .switch_engine(|_| Ok(()), || connection.forget(|| {}))
            .await
            .expect("a stored choice");
    }

    #[tokio::test]
    async fn a_changed_choice_forgets_a_failed_setup_even_without_a_connected_engine() {
        let connection = EngineConnection::new();
        let setup = failed_setup();
        let forgotten = connection.forgotten.notified();

        switch(&setup, &connection).await;

        assert_eq!(setup.current(), None);
        tokio::time::timeout(WAIT, forgotten)
            .await
            .expect("the connection is forgotten too");
    }

    #[tokio::test]
    async fn a_changed_choice_leaves_a_running_setup_alone() {
        let connection = EngineConnection::new();
        let setup = CurrentEngineSetup::default();
        let running = EngineSetup::starting_at(EngineSetupStep::DownloadPrograms);
        assert_eq!(setup.begin(&running), Ok(()));

        switch(&setup, &connection).await;

        assert_eq!(setup.current(), Some(running));
    }

    async fn remembers_the_setup_after_a_switch(setup: &CurrentEngineSetup) -> bool {
        let mut config = AppConfig::default();
        config.engine.setup_unfinished = true;
        let store_choice = |setup_goes_on| {
            config.switch_engine(EngineChoice::DetectedEngine, setup_goes_on);
            Ok(())
        };

        setup
            .switch_engine(store_choice, || async {})
            .await
            .expect("a stored choice");

        assert_eq!(config.engine.choice, Some(EngineChoice::DetectedEngine));
        config.engine.setup_unfinished
    }

    #[tokio::test]
    async fn a_changed_choice_keeps_a_requested_or_running_setup_remembered() {
        let setup = failed_setup();
        let request = setup.request();
        assert!(remembers_the_setup_after_a_switch(&setup).await);

        let first_state = EngineSetup::starting_at(EngineSetupStep::DownloadPrograms);
        assert_eq!(setup.begin(&first_state), Ok(()));
        drop(request);
        assert!(remembers_the_setup_after_a_switch(&setup).await);
    }

    #[tokio::test]
    async fn a_changed_choice_ends_the_memory_of_a_failed_or_earlier_setup() {
        for setup in [failed_setup(), CurrentEngineSetup::default()] {
            assert!(!remembers_the_setup_after_a_switch(&setup).await);
        }
    }

    #[test]
    fn a_vm_is_starting_until_the_last_start_of_its_engine_ends() {
        let setup = CurrentEngineSetup::default();
        let begin = || {
            setup
                .begin_vm_start(|| Ok(EngineChoice::NookatEngine))
                .expect("a start")
        };
        let first = begin();
        let second = begin();
        assert!(!setup.vm_is_starting(EngineChoice::DetectedEngine));

        drop(first);
        assert!(setup.vm_is_starting(EngineChoice::NookatEngine));
        drop(second);
        assert!(!setup.vm_is_starting(EngineChoice::NookatEngine));
    }

    #[test]
    fn a_vm_start_follows_a_choice_that_changes_while_it_begins() {
        let setup = CurrentEngineSetup::default();
        let reads = Cell::new(0);
        let read_engine_in_use = || {
            reads.set(reads.get() + 1);
            Ok(if reads.get() == 1 {
                EngineChoice::NookatEngine
            } else {
                EngineChoice::DetectedEngine
            })
        };

        let start = setup.begin_vm_start(read_engine_in_use).expect("a start");

        assert_eq!(start.engine(), EngineChoice::DetectedEngine);
        assert!(setup.vm_is_starting(EngineChoice::DetectedEngine));
        assert!(!setup.vm_is_starting(EngineChoice::NookatEngine));
    }

    #[tokio::test]
    async fn a_choice_that_could_not_be_stored_changes_nothing() {
        let setup = failed_setup();

        let switched = setup
            .switch_engine(
                |_| Err("no space".to_string()),
                || async { panic!("the connection stays") },
            )
            .await;

        assert_eq!(switched, Err("no space".to_string()));
        assert!(setup.current().is_some());
    }

    #[tokio::test]
    async fn a_choice_changes_only_after_another_engine_change_has_ended() {
        let connection = EngineConnection::new();
        let setup = CurrentEngineSetup::default();
        let other_change = setup.exclude_other_engine_changes().await;
        let stored = Cell::new(false);
        let store_choice = |_| {
            stored.set(true);
            Ok(())
        };
        let forget_connection = || connection.forget(|| {});
        let mut switching = std::pin::pin!(setup.switch_engine(store_choice, forget_connection));

        let waited = tokio::time::timeout(Duration::from_millis(50), &mut switching).await;
        assert!(waited.is_err());
        assert!(!stored.get());

        drop(other_change);
        assert_eq!(switching.await, Ok(()));
        assert!(stored.get());
    }

    fn forgets_the_remembered_setup(setup: &CurrentEngineSetup) -> bool {
        let forgotten = Cell::new(false);
        setup.forget_unfinished(|| forgotten.set(true));
        forgotten.get()
    }

    #[test]
    fn a_setup_stays_remembered_from_its_request_until_it_fails() {
        let setup = CurrentEngineSetup::default();
        assert!(forgets_the_remembered_setup(&setup));

        let first_request = setup.request();
        let second_request = setup.request();
        assert!(!forgets_the_remembered_setup(&setup));
        drop(first_request);
        assert!(!forgets_the_remembered_setup(&setup));

        let first_state = EngineSetup::starting_at(EngineSetupStep::DownloadPrograms);
        assert_eq!(setup.begin(&first_state), Ok(()));
        drop(second_request);
        assert!(!forgets_the_remembered_setup(&setup));

        setup.fail_if_running("no network");
        assert!(forgets_the_remembered_setup(&setup));
        assert_eq!(setup.current(), None);
    }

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
