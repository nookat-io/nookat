use crate::entities::{Container, Engine, EngineState, EngineTimeline, Image};
use crate::services::{engine, ContainersService, ImagesService, NetworksService, VolumesService};
use crate::state::SharedEngineState;
use bollard::models::ContainerSummary;
use bollard::query_parameters::EventsOptions;
use bollard::Docker;
use chrono::Utc;
use futures_util::{Stream, StreamExt};
use std::collections::HashMap;
use std::fmt;
use std::future::Future;
use std::sync::Arc;
use std::time::Duration;
use tauri::Emitter;
use tokio::sync::{Mutex, MutexGuard};
use tokio::task::{JoinError, JoinHandle, JoinSet};
use tokio::time::Interval;
use tracing::{debug, error, warn};

type MonitorResult<T> = Result<T, MonitorError>;

#[derive(Debug)]
pub enum MonitorError {
    EngineStoppedAnswering(String),
    Failed(Box<dyn std::error::Error + Send + Sync>),
}

impl MonitorError {
    fn of_failed_read(cause: String, engine_still_answers: bool) -> Self {
        if engine_still_answers {
            Self::Failed(cause.into())
        } else {
            Self::EngineStoppedAnswering(cause)
        }
    }
}

impl<E> From<E> for MonitorError
where
    E: Into<Box<dyn std::error::Error + Send + Sync>>,
{
    fn from(error: E) -> Self {
        Self::Failed(error.into())
    }
}

impl fmt::Display for MonitorError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EngineStoppedAnswering(cause) => {
                write!(f, "The engine stopped answering: {cause}")
            }
            Self::Failed(cause) => cause.fmt(f),
        }
    }
}

fn report_unpublished_state(error: &MonitorError) {
    match error {
        MonitorError::EngineStoppedAnswering(_) => {
            debug!("Engine state not published: {}", error)
        }
        MonitorError::Failed(_) => error!("Failed to publish the engine state: {}", error),
    }
}

struct BrokenStream {
    cause: Box<dyn std::error::Error + Send + Sync>,
    delivered_events: bool,
}

async fn follow_events_until_the_stream_breaks<T, E, Reaction>(
    events: impl Stream<Item = Result<T, E>>,
    mut react: impl FnMut() -> Reaction,
) -> BrokenStream
where
    E: Into<Box<dyn std::error::Error + Send + Sync>>,
    Reaction: Future<Output = ()>,
{
    futures_util::pin_mut!(events);
    let mut delivered_events = false;
    while let Some(event) = events.next().await {
        if let Err(e) = event {
            return BrokenStream {
                cause: e.into(),
                delivered_events,
            };
        }
        delivered_events = true;
        react().await;
    }
    BrokenStream {
        cause: "The Docker events stream ended".into(),
        delivered_events,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EventsWatchOutcome {
    NoEngine,
    BrokeBeforeAnyEvent,
    BrokeAfterEvents,
    EngineChanged,
}

const FIRST_RETRY_DELAY: Duration = Duration::from_secs(2);
const LONGEST_RETRY_DELAY: Duration = Duration::from_secs(16);

struct RetryDelay {
    next: Duration,
}

impl RetryDelay {
    fn new() -> Self {
        Self {
            next: FIRST_RETRY_DELAY,
        }
    }

    fn reset(&mut self) {
        self.next = FIRST_RETRY_DELAY;
    }

    fn take(&mut self) -> Duration {
        let delay = self.next;
        self.next = (delay * 2).min(LONGEST_RETRY_DELAY);
        delay
    }
}

async fn keep_following_events<Attempt, Wait>(
    mut attempt: impl FnMut() -> Attempt,
    mut wait: impl FnMut(Duration) -> Wait,
) where
    Attempt: Future<Output = EventsWatchOutcome>,
    Wait: Future<Output = ()>,
{
    let mut delay = RetryDelay::new();
    loop {
        match attempt().await {
            EventsWatchOutcome::EngineChanged => delay.reset(),
            EventsWatchOutcome::BrokeAfterEvents => {
                delay.reset();
                wait(delay.take()).await;
            }
            EventsWatchOutcome::NoEngine | EventsWatchOutcome::BrokeBeforeAnyEvent => {
                wait(delay.take()).await;
            }
        }
    }
}

#[derive(Default)]
struct MonitorTask {
    handle: Mutex<Option<JoinHandle<()>>>,
}

impl MonitorTask {
    async fn start_unless_running(&self, spawn: impl FnOnce() -> JoinHandle<()>) {
        let mut handle = self.handle.lock().await;

        match handle.take() {
            Some(running) if !running.is_finished() => {
                debug!("Engine state monitoring already running");
                *handle = Some(running);
                return;
            }
            Some(finished) => log_monitor_loop_exit(finished.await),
            None => {}
        }

        *handle = Some(spawn());
        debug!("Engine state monitoring started");
    }

    #[cfg(test)]
    async fn has_finished(&self) -> bool {
        self.handle
            .lock()
            .await
            .as_ref()
            .is_some_and(JoinHandle::is_finished)
    }
}

fn log_monitor_loop_exit(outcome: Result<(), JoinError>) {
    match outcome {
        Ok(()) => error!("Engine state monitoring ended, starting it again"),
        Err(e) => error!(
            "Engine state monitoring task failed: {}, starting it again",
            e
        ),
    }
}

const POLL_INTERVAL: Duration = Duration::from_secs(5);
const UNPUBLISHED_VERSION: u64 = 0;

async fn wait_for_the_next_publication(
    poll_interval: &mut Interval,
    connection_forgotten: impl Future<Output = ()>,
) {
    tokio::select! {
        _ = poll_interval.tick() => {}
        _ = connection_forgotten => {
            debug!("The engine connection was forgotten, publishing the new state at once");
        }
    }
}

pub struct EngineStateMonitor {
    state: Arc<SharedEngineState>,
    monitor_task: MonitorTask,
    last_published: Arc<Mutex<Option<EngineState>>>,
    app_handle: tauri::AppHandle,
}

impl EngineStateMonitor {
    pub fn new(state: Arc<SharedEngineState>, app_handle: tauri::AppHandle) -> Self {
        Self {
            state,
            monitor_task: MonitorTask::default(),
            last_published: Arc::new(Mutex::new(None)),
            app_handle,
        }
    }

    pub async fn start_monitoring(&self) {
        self.monitor_task
            .start_unless_running(|| {
                tokio::spawn(Self::monitor_loop(
                    self.state.clone(),
                    self.last_published.clone(),
                    self.app_handle.clone(),
                ))
            })
            .await;
    }

    async fn monitor_loop(
        state: Arc<SharedEngineState>,
        last_published: Arc<Mutex<Option<EngineState>>>,
        app_handle: tauri::AppHandle,
    ) {
        let follow_docker_events = || {
            Self::monitor_docker_events_continuously(
                state.clone(),
                last_published.clone(),
                app_handle.clone(),
            )
        };
        let mut docker_events = JoinSet::new();
        docker_events.spawn(follow_docker_events());

        let mut poll_interval = tokio::time::interval(POLL_INTERVAL);

        loop {
            let connection_forgotten = state.connection_forgotten();

            if let Some(exit) = docker_events.try_join_next() {
                log_docker_events_task_exit(exit);
                docker_events.spawn(follow_docker_events());
            }

            if let Err(e) = Self::publish_if_changed(&state, &last_published, &app_handle).await {
                report_unpublished_state(&e);
            }

            wait_for_the_next_publication(&mut poll_interval, connection_forgotten).await;
        }
    }

    async fn monitor_docker_events_continuously(
        state: Arc<SharedEngineState>,
        last_published: Arc<Mutex<Option<EngineState>>>,
        app_handle: tauri::AppHandle,
    ) {
        keep_following_events(
            || Self::follow_docker_events_once(&state, &last_published, &app_handle),
            tokio::time::sleep,
        )
        .await
    }

    async fn follow_docker_events_once(
        state: &Arc<SharedEngineState>,
        last_published: &Arc<Mutex<Option<EngineState>>>,
        app_handle: &tauri::AppHandle,
    ) -> EventsWatchOutcome {
        let connection_forgotten = state.connection_forgotten();
        let engine = match state.get_engine().await {
            Ok(engine) => engine,
            Err(e) => {
                warn!("The engine is not available: {}", e);
                return EventsWatchOutcome::NoEngine;
            }
        };
        let Some(docker) = &engine.docker else {
            debug!("No engine runs, waiting before following its events");
            return EventsWatchOutcome::NoEngine;
        };

        let events = docker.events(Some(EventsOptions::default()));
        let follow_events = follow_events_until_the_stream_breaks(events, move || async move {
            debug!("Docker event received, broadcasting state update");
            if let Err(e) = Self::publish_if_changed(state, last_published, app_handle).await {
                report_unpublished_state(&e);
            }
        });

        let broken = tokio::select! {
            _ = connection_forgotten => {
                debug!("The engine connection was forgotten, following the new engine's events");
                return EventsWatchOutcome::EngineChanged;
            }
            broken = follow_events => broken,
        };

        warn!("Docker events monitoring error: {}", broken.cause);
        if !engine::still_answers(docker).await {
            warn!("The engine stopped answering, Nookat will connect again");
            state.forget_connection().await;
        }

        if broken.delivered_events {
            EventsWatchOutcome::BrokeAfterEvents
        } else {
            EventsWatchOutcome::BrokeBeforeAnyEvent
        }
    }

    pub async fn publish_current_state(&self) -> MonitorResult<EngineState> {
        let (mut last_published, current) =
            Self::lock_then_read(&self.state, &self.last_published).await?;
        Ok(Self::publish(&mut last_published, current, &self.app_handle)?.clone())
    }

    async fn publish_if_changed(
        state: &SharedEngineState,
        last_published: &Mutex<Option<EngineState>>,
        app_handle: &tauri::AppHandle,
    ) -> MonitorResult<()> {
        let (mut last_published, current) = Self::lock_then_read(state, last_published).await?;

        let changed = last_published
            .as_ref()
            .is_none_or(|previous| Self::has_state_changed(previous, &current));
        if changed {
            let published = Self::publish(&mut last_published, current, app_handle)?;
            debug!(
                "Engine state {} broadcasted via Tauri event",
                published.version
            );
        }

        Ok(())
    }

    async fn lock_then_read<'a>(
        state: &SharedEngineState,
        last_published: &'a Mutex<Option<EngineState>>,
    ) -> MonitorResult<(MutexGuard<'a, Option<EngineState>>, EngineState)> {
        let last_published = last_published.lock().await;
        let engine = state.get_engine().await?;
        let current = Self::read_engine_state(&engine, state.engine_timeline()).await?;
        Ok((last_published, current))
    }

    fn publish<'a>(
        last_published: &'a mut MutexGuard<'_, Option<EngineState>>,
        mut snapshot: EngineState,
        app_handle: &tauri::AppHandle,
    ) -> MonitorResult<&'a EngineState> {
        snapshot.version = last_published
            .as_ref()
            .map_or(1, |previous| previous.version + 1);
        app_handle.emit("engine_state_update", &serde_json::to_value(&snapshot)?)?;
        Ok(last_published.insert(snapshot))
    }

    fn has_state_changed(old_state: &EngineState, new_state: &EngineState) -> bool {
        old_state.containers != new_state.containers
            || old_state.images != new_state.images
            || old_state.volumes != new_state.volumes
            || old_state.networks != new_state.networks
            || old_state.engine_status != new_state.engine_status
            || old_state.engine_timeline.status_since != new_state.engine_timeline.status_since
    }

    async fn read_engine_state(
        engine: &Engine,
        engine_timeline: EngineTimeline,
    ) -> MonitorResult<EngineState> {
        let Some(docker) = &engine.docker else {
            return Ok(Self::status_only_state(engine, engine_timeline));
        };

        let lists = tokio::try_join!(
            Self::read_containers_then_images(docker),
            VolumesService::get_volumes(docker),
            NetworksService::get_networks(docker)
        );
        let ((containers, images), volumes, networks) = match lists {
            Ok(lists) => lists,
            Err(cause) => {
                let engine_still_answers = engine::still_answers(docker).await;
                return Err(MonitorError::of_failed_read(cause, engine_still_answers));
            }
        };

        Ok(EngineState {
            containers: containers_by_id(containers),
            images: keyed_by(images, |image| image.id.clone()),
            volumes: keyed_by(volumes, |volume| volume.name.clone()),
            networks: keyed_by(networks, |network| network.name.clone()),
            engine_status: engine.engine_status.clone(),
            engine_timeline,
            version: UNPUBLISHED_VERSION,
            last_updated: Utc::now(),
        })
    }

    async fn read_containers_then_images(
        docker: &Docker,
    ) -> Result<(Vec<ContainerSummary>, Vec<Image>), String> {
        let containers = ContainersService::get_containers(docker).await?;
        let images = ImagesService::get_images(docker, &containers).await?;
        Ok((containers, images))
    }

    fn status_only_state(engine: &Engine, engine_timeline: EngineTimeline) -> EngineState {
        EngineState {
            engine_status: engine.engine_status.clone(),
            engine_timeline,
            version: UNPUBLISHED_VERSION,
            last_updated: Utc::now(),
            ..EngineState::default()
        }
    }
}

fn log_docker_events_task_exit(outcome: Result<(), JoinError>) {
    match outcome {
        Ok(()) => error!("Docker events monitoring ended, starting it again"),
        Err(e) => error!(
            "Docker events monitoring task failed: {}, starting it again",
            e
        ),
    }
}

fn containers_by_id(summaries: Vec<ContainerSummary>) -> HashMap<String, Container> {
    summaries
        .into_iter()
        .enumerate()
        .map(|(index, summary)| {
            let container = Container::from(summary);
            let key = container
                .id
                .clone()
                .filter(|id| !id.is_empty())
                .unwrap_or_else(|| format!("container_{index}"));
            (key, container)
        })
        .collect()
}

fn keyed_by<T>(items: Vec<T>, key_of: impl Fn(&T) -> String) -> HashMap<String, T> {
    items
        .into_iter()
        .map(|item| (key_of(&item), item))
        .filter(|(key, _)| !key.is_empty())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{
        containers_by_id, follow_events_until_the_stream_breaks, keep_following_events, keyed_by,
        report_unpublished_state, wait_for_the_next_publication, EngineStateMonitor,
        EventsWatchOutcome, MonitorError, MonitorTask,
    };
    use crate::entities::{
        Container, EngineInfo, EngineState, EngineStatus, EngineTimeline, Image, Network, Volume,
    };
    use bollard::models::{ContainerSummary, ContainerSummaryStateEnum as ContainerState};
    use chrono::{Duration as ChronoDuration, Utc};
    use std::cell::{Cell, RefCell};
    use std::collections::HashMap;
    use std::collections::VecDeque;
    use std::future::Future;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;
    use tracing::instrument::WithSubscriber;
    use tracing::{Event, Level, Subscriber};
    use tracing_subscriber::layer::{Context, Layer, SubscriberExt};

    #[derive(Clone, Default)]
    struct LoggedLevels(Arc<Mutex<Vec<Level>>>);

    impl<S: Subscriber> Layer<S> for LoggedLevels {
        fn on_event(&self, event: &Event<'_>, _: Context<'_, S>) {
            self.0.lock().unwrap().push(*event.metadata().level());
        }
    }

    async fn levels_logged_by<T>(work: impl Future<Output = T>) -> (T, Vec<Level>) {
        let logged = LoggedLevels::default();
        let output = work
            .with_subscriber(tracing_subscriber::registry().with(logged.clone()))
            .await;
        let levels = logged.0.lock().unwrap().clone();
        (output, levels)
    }

    async fn levels_logged_reporting(error: MonitorError) -> Vec<Level> {
        let ((), levels) = levels_logged_by(async { report_unpublished_state(&error) }).await;
        levels
    }

    #[tokio::test]
    async fn a_read_that_failed_because_the_engine_stopped_answering_is_logged_at_debug() {
        let error = MonitorError::of_failed_read(
            "Failed to list containers: client error (Connect)".to_string(),
            false,
        );

        assert!(matches!(error, MonitorError::EngineStoppedAnswering(_)));
        assert_eq!(levels_logged_reporting(error).await, [Level::DEBUG]);
    }

    #[tokio::test]
    async fn a_read_that_failed_while_the_engine_still_answers_is_logged_as_an_error() {
        let error = MonitorError::of_failed_read(
            "Failed to list volumes: the volume store is locked".to_string(),
            true,
        );

        assert!(matches!(error, MonitorError::Failed(_)));
        assert_eq!(levels_logged_reporting(error).await, [Level::ERROR]);
    }

    #[tokio::test]
    async fn a_state_that_could_not_be_sent_to_the_app_is_logged_as_an_error() {
        let error = MonitorError::from("the webview is gone");

        assert_eq!(levels_logged_reporting(error).await, [Level::ERROR]);
    }

    #[tokio::test]
    async fn the_wait_between_two_polls_ends_as_soon_as_the_connection_is_forgotten() {
        let mut poll_interval = tokio::time::interval(Duration::from_secs(3600));
        poll_interval.tick().await;
        let forgotten = tokio::sync::Notify::new();
        let connection_forgotten = forgotten.notified();

        forgotten.notify_waiters();

        tokio::time::timeout(
            Duration::from_secs(1),
            wait_for_the_next_publication(&mut poll_interval, connection_forgotten),
        )
        .await
        .expect("the wait lasts until the next poll");
    }

    #[tokio::test]
    async fn the_wait_between_two_polls_ends_with_the_next_poll_while_the_connection_stays() {
        let mut poll_interval = tokio::time::interval(Duration::from_millis(100));
        poll_interval.tick().await;
        let connection_stays = std::future::pending();

        let mut wait = Box::pin(wait_for_the_next_publication(
            &mut poll_interval,
            connection_stays,
        ));

        assert!(tokio::time::timeout(Duration::ZERO, &mut wait)
            .await
            .is_err());
        tokio::time::timeout(Duration::from_secs(5), wait)
            .await
            .expect("the next poll ends the wait");
    }

    #[tokio::test]
    async fn a_failing_events_stream_ends_the_watch_instead_of_spinning() {
        let endless_errors =
            futures_util::stream::repeat_with(|| Err::<(), _>("connection refused"));
        let mut reactions = 0;

        let watch = follow_events_until_the_stream_breaks(endless_errors, || {
            reactions += 1;
            async {}
        });
        let broken = tokio::time::timeout(Duration::from_secs(1), watch)
            .await
            .expect("the watch spins on a failing stream");

        assert_eq!(broken.cause.to_string(), "connection refused");
        assert!(!broken.delivered_events);
        assert_eq!(reactions, 0);
    }

    #[tokio::test]
    async fn reacts_to_every_event_and_reports_a_stream_that_ends_as_a_lost_engine() {
        let events = futures_util::stream::iter([Ok::<_, &str>(()), Ok(())]);
        let mut reactions = 0;

        let broken = follow_events_until_the_stream_breaks(events, || {
            reactions += 1;
            async {}
        })
        .await;

        assert_eq!(reactions, 2);
        assert!(broken.delivered_events);
    }

    async fn waits_between_tries(outcomes: &[EventsWatchOutcome]) -> (Vec<Duration>, usize) {
        let scripted = RefCell::new(outcomes.iter().copied().collect::<VecDeque<_>>());
        let tries = Cell::new(0);
        let waits = RefCell::new(Vec::new());

        let attempt = || {
            tries.set(tries.get() + 1);
            let next = scripted.borrow_mut().pop_front();
            async move {
                match next {
                    Some(outcome) => outcome,
                    None => std::future::pending().await,
                }
            }
        };
        let wait = |delay| {
            waits.borrow_mut().push(delay);
            async {}
        };

        let following = keep_following_events(attempt, wait);
        assert!(tokio::time::timeout(Duration::from_secs(1), following)
            .await
            .is_err());

        let scripted_tries = tries.get() - 1;
        (waits.into_inner(), scripted_tries)
    }

    fn seconds(values: &[u64]) -> Vec<Duration> {
        values.iter().copied().map(Duration::from_secs).collect()
    }

    #[tokio::test]
    async fn keeps_following_after_five_tries_without_an_engine() {
        let (waits, tries) = waits_between_tries(&[EventsWatchOutcome::NoEngine; 7]).await;

        assert_eq!(tries, 7);
        assert_eq!(waits, seconds(&[2, 4, 8, 16, 16, 16, 16]));
    }

    #[tokio::test]
    async fn a_stream_that_breaks_before_any_event_keeps_the_delay_growing() {
        let (waits, _) = waits_between_tries(&[EventsWatchOutcome::BrokeBeforeAnyEvent; 3]).await;

        assert_eq!(waits, seconds(&[2, 4, 8]));
    }

    #[tokio::test]
    async fn a_stream_that_delivered_events_starts_the_delay_again() {
        let (waits, _) = waits_between_tries(&[
            EventsWatchOutcome::BrokeBeforeAnyEvent,
            EventsWatchOutcome::BrokeBeforeAnyEvent,
            EventsWatchOutcome::BrokeAfterEvents,
            EventsWatchOutcome::BrokeBeforeAnyEvent,
        ])
        .await;

        assert_eq!(waits, seconds(&[2, 4, 2, 4]));
    }

    #[tokio::test]
    async fn a_changed_engine_is_followed_without_waiting() {
        let (waits, tries) = waits_between_tries(&[
            EventsWatchOutcome::BrokeBeforeAnyEvent,
            EventsWatchOutcome::EngineChanged,
            EventsWatchOutcome::BrokeBeforeAnyEvent,
        ])
        .await;

        assert_eq!(tries, 3);
        assert_eq!(waits, seconds(&[2, 2]));
    }

    #[tokio::test]
    async fn a_running_monitor_is_not_started_twice() {
        let monitor = MonitorTask::default();
        let starts = Cell::new(0);
        let spawn = || {
            starts.set(starts.get() + 1);
            tokio::spawn(std::future::pending())
        };

        monitor.start_unless_running(spawn).await;
        monitor.start_unless_running(spawn).await;

        assert_eq!(starts.get(), 1);
    }

    #[tokio::test]
    async fn a_monitor_whose_task_ended_is_started_again() {
        let monitor = MonitorTask::default();
        let starts = Cell::new(0);
        let spawn = || {
            starts.set(starts.get() + 1);
            tokio::spawn(async { panic!("the monitor loop broke") })
        };

        monitor.start_unless_running(spawn).await;
        tokio::time::timeout(Duration::from_secs(1), async {
            while !monitor.has_finished().await {
                tokio::task::yield_now().await;
            }
        })
        .await
        .expect("the panicking monitor loop never finished");
        monitor.start_unless_running(spawn).await;

        assert_eq!(starts.get(), 2);
    }

    fn container(id: &str, state: ContainerState) -> Container {
        Container::from(ContainerSummary {
            id: Some(id.to_string()),
            state: Some(state),
            ..Default::default()
        })
    }

    fn with_containers(containers: &[(&str, ContainerState)]) -> EngineState {
        EngineState {
            containers: containers
                .iter()
                .map(|(id, state)| (id.to_string(), container(id, *state)))
                .collect(),
            ..EngineState::default()
        }
    }

    #[test]
    fn a_container_changing_state_is_a_change() {
        let before = with_containers(&[("a", ContainerState::RUNNING)]);
        let after = with_containers(&[("a", ContainerState::EXITED)]);

        assert!(EngineStateMonitor::has_state_changed(&before, &after));
    }

    #[test]
    fn a_container_replaced_by_another_is_a_change_even_when_the_count_holds() {
        let before = with_containers(&[("a", ContainerState::RUNNING)]);
        let after = with_containers(&[("b", ContainerState::RUNNING)]);

        assert!(EngineStateMonitor::has_state_changed(&before, &after));
    }

    #[test]
    fn an_engine_status_change_is_a_change() {
        let before = EngineState::default();
        let after = EngineState {
            engine_status: EngineStatus::Running(EngineInfo::Docker),
            ..EngineState::default()
        };

        assert!(EngineStateMonitor::has_state_changed(&before, &after));
    }

    #[test]
    fn an_identical_snapshot_is_not_a_change() {
        let snapshot = with_containers(&[("a", ContainerState::RUNNING)]);

        assert!(!EngineStateMonitor::has_state_changed(
            &snapshot,
            &snapshot.clone()
        ));
    }

    fn named_container(name: &str) -> Container {
        Container::from(ContainerSummary {
            id: Some("a".to_string()),
            names: Some(vec![name.to_string()]),
            state: Some(ContainerState::RUNNING),
            ..Default::default()
        })
    }

    fn image(id: &str) -> Image {
        Image {
            id: id.to_string(),
            repository: None,
            tag: None,
            image_id: id.to_string(),
            created: 0,
            size: 0,
            in_use: false,
            dangling: false,
        }
    }

    fn network(in_use: bool) -> Network {
        Network::from_summary(
            bollard::models::Network {
                name: Some("net".into()),
                ..Default::default()
            },
            in_use,
        )
    }

    fn volume(in_use: bool) -> Volume {
        Volume::from_summary(
            bollard::models::Volume {
                name: "vol".into(),
                ..Default::default()
            },
            in_use,
        )
    }

    #[test]
    fn a_renamed_container_is_a_change() {
        let before = EngineState {
            containers: HashMap::from([("a".to_string(), named_container("/a"))]),
            ..EngineState::default()
        };
        let after = EngineState {
            containers: HashMap::from([("a".to_string(), named_container("/b"))]),
            ..EngineState::default()
        };

        assert!(EngineStateMonitor::has_state_changed(&before, &after));
    }

    #[test]
    fn an_image_replaced_by_another_is_a_change_even_when_the_count_holds() {
        let before = EngineState {
            images: HashMap::from([("sha256:a".to_string(), image("sha256:a"))]),
            ..EngineState::default()
        };
        let after = EngineState {
            images: HashMap::from([("sha256:b".to_string(), image("sha256:b"))]),
            ..EngineState::default()
        };

        assert!(EngineStateMonitor::has_state_changed(&before, &after));
    }

    #[test]
    fn a_network_coming_into_use_is_a_change() {
        let before = EngineState {
            networks: HashMap::from([("net".to_string(), network(false))]),
            ..EngineState::default()
        };
        let after = EngineState {
            networks: HashMap::from([("net".to_string(), network(true))]),
            ..EngineState::default()
        };

        assert!(EngineStateMonitor::has_state_changed(&before, &after));
    }

    #[test]
    fn a_volume_coming_into_use_is_a_change() {
        let before = EngineState {
            volumes: HashMap::from([("vol".to_string(), volume(false))]),
            ..EngineState::default()
        };
        let after = EngineState {
            volumes: HashMap::from([("vol".to_string(), volume(true))]),
            ..EngineState::default()
        };

        assert!(EngineStateMonitor::has_state_changed(&before, &after));
    }

    #[test]
    fn a_new_snapshot_with_the_same_content_is_not_a_change() {
        let before = EngineState {
            containers: HashMap::from([("a".to_string(), named_container("/a"))]),
            images: HashMap::from([("sha256:a".to_string(), image("sha256:a"))]),
            volumes: HashMap::from([("vol".to_string(), volume(true))]),
            networks: HashMap::from([("net".to_string(), network(true))]),
            engine_status: EngineStatus::Running(EngineInfo::Docker),
            engine_timeline: EngineTimeline {
                status_since: Utc::now(),
                last_reachable_at: Some(Utc::now()),
            },
            version: 1,
            last_updated: Utc::now(),
        };
        let after = EngineState {
            engine_timeline: EngineTimeline {
                last_reachable_at: Some(Utc::now() + ChronoDuration::seconds(5)),
                ..before.engine_timeline.clone()
            },
            version: 2,
            last_updated: before.last_updated + ChronoDuration::seconds(5),
            ..before.clone()
        };

        assert!(!EngineStateMonitor::has_state_changed(&before, &after));
    }

    #[test]
    fn an_outage_between_two_snapshots_is_a_change() {
        let before = EngineState {
            engine_status: EngineStatus::Running(EngineInfo::Docker),
            ..EngineState::default()
        };
        let after = EngineState {
            engine_timeline: EngineTimeline {
                status_since: before.engine_timeline.status_since + ChronoDuration::seconds(30),
                ..before.engine_timeline.clone()
            },
            ..before.clone()
        };

        assert!(EngineStateMonitor::has_state_changed(&before, &after));
    }

    #[test]
    fn containers_without_an_id_get_a_positional_key() {
        let containers = containers_by_id(vec![
            ContainerSummary {
                id: Some("abc".to_string()),
                ..Default::default()
            },
            ContainerSummary {
                id: Some(String::new()),
                ..Default::default()
            },
            ContainerSummary::default(),
        ]);

        let mut keys: Vec<_> = containers.keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["abc", "container_1", "container_2"]);
    }

    #[test]
    fn items_with_an_empty_key_are_left_out() {
        let names = keyed_by(vec!["vol-a".to_string(), String::new()], |name| {
            name.clone()
        });

        assert_eq!(
            names,
            HashMap::from([("vol-a".to_string(), "vol-a".to_string())])
        );
    }

    #[cfg(unix)]
    mod against_a_fake_daemon {
        use super::super::{report_unpublished_state, EngineStateMonitor, MonitorError};
        use super::levels_logged_by;
        use crate::entities::{Engine, EngineInfo, EngineStatus, EngineTimeline};
        use crate::services::fake_docker_daemon::{
            connect, http_response, request_lines, serve_daemon,
        };
        use std::path::Path;
        use tracing::Level;

        const CONTAINERS: &str = r#"[{"Id":"web-1","ImageID":"sha256:web","Names":["/web"]}]"#;
        const IMAGES: &str = r#"[{"Id":"sha256:web","ParentId":"","RepoTags":["web:latest"],"RepoDigests":[],"Created":0,"Size":0,"SharedSize":-1,"Labels":{},"Containers":-1}]"#;

        fn answer(request: &str) -> String {
            let path = request.split_whitespace().nth(1).unwrap_or_default();
            let body = if path.contains("/containers/json") {
                CONTAINERS
            } else if path.contains("/images/json") {
                IMAGES
            } else if path.contains("/volumes") {
                r#"{"Volumes":[],"Warnings":[]}"#
            } else {
                "[]"
            };
            http_response("200 OK", "application/json", body)
        }

        fn engine_at(socket: &Path) -> Engine {
            Engine {
                engine_status: EngineStatus::Running(EngineInfo::Docker),
                docker: Some(connect(socket)),
                endpoint: None,
            }
        }

        async fn failed_publication(engine: &Engine) -> (MonitorError, Vec<Level>) {
            levels_logged_by(async {
                let error =
                    EngineStateMonitor::read_engine_state(engine, EngineTimeline::default())
                        .await
                        .expect_err("the engine cannot be read");
                report_unpublished_state(&error);
                error
            })
            .await
        }

        #[tokio::test]
        async fn an_engine_that_went_away_before_a_read_logs_nothing_at_error() {
            let dir = tempfile::tempdir().unwrap();
            let socket = dir.path().join("docker.sock");
            let daemon = std::os::unix::net::UnixListener::bind(&socket).unwrap();
            let engine = engine_at(&socket);
            drop(daemon);

            let (error, levels) = failed_publication(&engine).await;

            assert!(
                matches!(error, MonitorError::EngineStoppedAnswering(_)),
                "{error:?}"
            );
            assert!(!levels.contains(&Level::ERROR), "{levels:?}");
        }

        #[tokio::test]
        async fn an_engine_that_hangs_up_in_the_middle_of_a_read_logs_nothing_at_error() {
            let dir = tempfile::tempdir().unwrap();
            let socket = dir.path().join("docker.sock");
            let daemon = tokio::net::UnixListener::bind(&socket).unwrap();
            tokio::spawn(async move {
                while let Ok((connection, _)) = daemon.accept().await {
                    drop(connection);
                }
            });

            let (error, levels) = failed_publication(&engine_at(&socket)).await;

            assert!(
                matches!(error, MonitorError::EngineStoppedAnswering(_)),
                "{error:?}"
            );
            assert!(!levels.contains(&Level::ERROR), "{levels:?}");
        }

        #[tokio::test]
        async fn a_list_that_fails_while_the_engine_answers_the_ping_is_logged_as_an_error() {
            let dir = tempfile::tempdir().unwrap();
            let socket = dir.path().join("docker.sock");
            serve_daemon(&socket, |request| {
                if request.contains("/_ping") {
                    http_response("200 OK", "text/plain", "OK")
                } else {
                    http_response(
                        "500 Internal Server Error",
                        "application/json",
                        r#"{"message":"the daemon store is locked"}"#,
                    )
                }
            });

            let (error, levels) = failed_publication(&engine_at(&socket)).await;

            assert!(
                matches!(&error, MonitorError::Failed(cause) if cause.to_string().contains("the daemon store is locked")),
                "{error:?}"
            );
            assert!(levels.contains(&Level::ERROR), "{levels:?}");
        }

        #[tokio::test]
        async fn a_snapshot_never_asks_the_daemon_for_container_sizes() {
            let dir = tempfile::tempdir().unwrap();
            let socket = dir.path().join("docker.sock");
            let requests = serve_daemon(&socket, answer);
            let engine = engine_at(&socket);

            let state = EngineStateMonitor::read_engine_state(&engine, EngineTimeline::default())
                .await
                .unwrap();

            let lines = request_lines(&requests);
            assert!(
                lines.iter().all(|line| !line.contains("size=true")),
                "{lines:?}"
            );
            assert!(
                lines.iter().all(|line| !line.contains("/system/df")),
                "{lines:?}"
            );
            let web = state
                .images
                .values()
                .find(|image| image.image_id == "sha256:web")
                .expect("the image sha256:web is listed");
            assert!(web.in_use);
        }
    }
}
