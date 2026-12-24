use crate::entities::{
    ColimaProfileStatus, EndpointFailure, Engine, EngineChoice, EngineUnreachable,
};
#[cfg(any(target_os = "macos", test))]
use crate::entities::{
    ConnectedEngine, DetectedEngineOption, DetectedEngineState, NookatEngineState,
};
use crate::services::shell::{get_docker_context_endpoints, is_docker_command_available};
use crate::state::CurrentEngineSetup;

use bollard::Docker;
#[cfg(any(target_os = "macos", test))]
use connected_engine::describe_managed_colima;
use connected_engine::is_same_local_socket;
#[cfg(any(target_os = "macos", test))]
use std::future::Future;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tracing::{debug, instrument, warn};

#[cfg(any(target_os = "macos", test))]
mod command_progress;
mod connected_engine;
#[cfg(target_os = "macos")]
mod macos;
mod reachability;

#[cfg(target_os = "macos")]
pub use command_progress::CommandProgress;
#[cfg(any(target_os = "macos", all(test, unix)))]
pub use command_progress::KEPT_LOG_LINES;
pub use connected_engine::describe_connected_engine;

#[cfg(target_os = "macos")]
pub use macos::*;

#[cfg(not(target_os = "macos"))]
mod unmanaged_colima;

#[cfg(not(target_os = "macos"))]
pub use unmanaged_colima::*;

pub const COLIMA_MANAGED: bool = cfg!(target_os = "macos");

const DOCKER_HOST_ENV_VAR: &str = "DOCKER_HOST";
const ANSWER_TIMEOUT: Duration = Duration::from_secs(5);
const ENDPOINT_THE_DOCKER_CLI_USES: usize = 1;

#[cfg(any(target_os = "macos", test))]
const ENGINE_IS_IN_USE: &str = "Nookat uses this engine now, so it was not stopped.";
#[cfg(any(target_os = "macos", test))]
const ENGINE_IS_BEING_SET_UP: &str = "Nookat Engine is being set up, so it was not stopped.";

#[cfg(unix)]
const DEFAULT_DOCKER_HOST: &str = "unix:///var/run/docker.sock";

#[cfg(windows)]
const DEFAULT_DOCKER_HOST: &str = "npipe:////./pipe/docker_engine";

#[cfg(any(not(target_os = "macos"), test))]
pub fn colima_unmanaged<T>() -> Result<T, String> {
    Err(format!(
        "Colima is only supported on macOS. On {} Nookat connects to a Docker daemon that is already running.",
        std::env::consts::OS
    ))
}

#[cfg(any(target_os = "macos", test))]
pub fn should_stop_vm(status: &Result<bool, String>) -> bool {
    let vm_known_to_be_stopped = matches!(status, Ok(false));
    !vm_known_to_be_stopped
}

fn endpoints_in_docker_cli_order(
    docker_host: Option<String>,
    context_endpoints: Vec<String>,
) -> Vec<String> {
    let mut endpoints = Vec::new();
    let candidates = docker_host
        .into_iter()
        .chain(context_endpoints)
        .chain([DEFAULT_DOCKER_HOST.to_string()]);

    for endpoint in candidates {
        if !endpoint.is_empty() && !endpoints.contains(&endpoint) {
            endpoints.push(endpoint);
        }
    }

    endpoints
}

pub async fn still_answers(docker: &Docker) -> bool {
    reachability::answers(docker, ANSWER_TIMEOUT).await
}

pub struct InstalledColima {
    pub endpoint: String,
    pub profile: String,
    pub vm: ColimaProfileStatus,
}

#[derive(Default)]
pub struct ColimaInstallation {
    pub installed: Option<InstalledColima>,
    pub has_only_nookat_programs: bool,
    pub nookat_engine_has_a_vm: bool,
}

impl ColimaInstallation {
    fn of_the_user(self) -> Option<InstalledColima> {
        let has_only_nookat_programs = self.has_only_nookat_programs;
        self.installed
            .filter(|colima| belongs_to_the_user(has_only_nookat_programs, colima.vm))
    }

    fn is_a_setup_that_stopped_early(&self) -> bool {
        let user_has_a_colima = self
            .installed
            .as_ref()
            .is_some_and(|colima| belongs_to_the_user(self.has_only_nookat_programs, colima.vm));
        self.has_only_nookat_programs && !user_has_a_colima && !self.nookat_engine_has_a_vm
    }
}

fn belongs_to_the_user(has_only_nookat_programs: bool, vm: ColimaProfileStatus) -> bool {
    !has_only_nookat_programs || vm != ColimaProfileStatus::Missing
}

#[cfg(any(target_os = "macos", test))]
fn nookat_engine_state(vm: Option<ColimaProfileStatus>) -> NookatEngineState {
    match vm {
        None | Some(ColimaProfileStatus::Missing) => NookatEngineState::NotSetUp,
        Some(ColimaProfileStatus::Running) => NookatEngineState::Running,
        Some(_) => NookatEngineState::Stopped,
    }
}

#[cfg(any(target_os = "macos", test))]
fn check_engine_is_unused(
    engine: EngineChoice,
    choice: Option<EngineChoice>,
    setup_runs: bool,
) -> Result<(), String> {
    if engine == choice.unwrap_or(EngineChoice::DetectedEngine) {
        return Err(ENGINE_IS_IN_USE.to_string());
    }
    if engine == EngineChoice::NookatEngine && setup_runs {
        return Err(ENGINE_IS_BEING_SET_UP.to_string());
    }
    Ok(())
}

#[cfg(any(target_os = "macos", test))]
async fn stop_if_unused<Stopping>(
    engine: EngineChoice,
    setup: &CurrentEngineSetup,
    read_choice: impl Fn() -> Result<Option<EngineChoice>, String>,
    stop: impl FnOnce() -> Stopping,
) -> Result<(), String>
where
    Stopping: Future<Output = Result<(), String>>,
{
    loop {
        let no_other_change = setup.exclude_other_engine_changes().await;
        let setup_runs = setup.running().is_some();
        check_engine_is_unused(engine, read_choice()?, setup_runs)?;
        if !setup.vm_is_starting(engine) {
            return stop().await;
        }

        debug!("The unused engine is still starting, stopping it after that");
        drop(no_other_change);
        setup.vm_start_ended(engine).await;
    }
}

#[cfg(target_os = "macos")]
async fn find_detected_engine(
    app: &AppHandle,
    connected: Option<&Engine>,
    managed_colima_endpoint: &str,
) -> Option<DetectedEngineOption> {
    let nookat_engine = nookat_engine_endpoint();
    if let Some((docker, endpoint)) =
        connection_to_a_detected_engine(connected, nookat_engine.as_deref())
    {
        return Some(describe_answering_engine(docker, endpoint, managed_colima_endpoint).await);
    }

    let search = search_for_an_engine(app, nookat_engine.as_deref()).await;
    if let Some((docker, endpoint)) = &search.answering {
        return Some(describe_answering_engine(docker, endpoint, managed_colima_endpoint).await);
    }

    let colima = read_colima_installation(app).await.of_the_user();
    let reason = unreachable_reason(search.docker_cli, search.failures, colima);
    detected_engine_behind(reason, managed_colima_endpoint)
}

#[cfg(any(target_os = "macos", test))]
fn connection_to_a_detected_engine<'a>(
    connected: Option<&'a Engine>,
    nookat_engine: Option<&str>,
) -> Option<(&'a Docker, &'a str)> {
    let engine = connected?;
    let endpoint = engine.endpoint.as_deref()?;
    (!is_the_nookat_engine(endpoint, nookat_engine)).then_some((engine.docker.as_ref()?, endpoint))
}

#[cfg(any(target_os = "macos", all(test, unix)))]
async fn describe_answering_engine(
    docker: &Docker,
    endpoint: &str,
    managed_colima_endpoint: &str,
) -> DetectedEngineOption {
    let info = tokio::time::timeout(ANSWER_TIMEOUT, docker.info())
        .await
        .ok()
        .and_then(Result::ok)
        .unwrap_or_default();
    let engine = describe_connected_engine(
        endpoint,
        info.operating_system.as_deref(),
        info.name.as_deref(),
        Some(managed_colima_endpoint),
    );
    detected_engine_option(engine, DetectedEngineState::Running)
}

#[cfg(any(target_os = "macos", test))]
fn detected_engine_behind(
    reason: EngineUnreachable,
    managed_colima_endpoint: &str,
) -> Option<DetectedEngineOption> {
    match reason {
        EngineUnreachable::NoDockerCli | EngineUnreachable::NoEngine => None,
        EngineUnreachable::ColimaNotRunning { profile, .. } => Some(detected_engine_option(
            describe_managed_colima(managed_colima_endpoint, &profile),
            DetectedEngineState::Stopped,
        )),
        EngineUnreachable::Endpoint {
            endpoint, failure, ..
        }
        | EngineUnreachable::UnchosenEndpoint {
            endpoint, failure, ..
        } => Some(detected_engine_option(
            describe_connected_engine(&endpoint, None, None, Some(managed_colima_endpoint)),
            state_after(&failure),
        )),
    }
}

#[cfg(any(target_os = "macos", test))]
fn state_after(failure: &EndpointFailure) -> DetectedEngineState {
    match failure {
        EndpointFailure::NothingThere | EndpointFailure::Refused => DetectedEngineState::Stopped,
        EndpointFailure::PermissionDenied
        | EndpointFailure::NoAnswer
        | EndpointFailure::Failed { .. } => DetectedEngineState::NotAnswering,
    }
}

#[cfg(any(target_os = "macos", test))]
fn detected_engine_option(
    engine: ConnectedEngine,
    state: DetectedEngineState,
) -> DetectedEngineOption {
    DetectedEngineOption {
        name: engine.name,
        endpoint: engine.endpoint,
        state,
        is_managed_colima: engine.is_managed_colima,
    }
}

#[instrument(skip_all, err)]
pub async fn create_engine(app: &AppHandle) -> Result<Engine, String> {
    debug!("Creating an engine instance");

    let engine = match (engine_choice(), nookat_engine_endpoint()) {
        (Some(EngineChoice::NookatEngine), Some(endpoint)) => {
            connect_to_the_nookat_engine(app, endpoint).await?
        }
        (choice, nookat_engine) => detect_engine(app, choice, nookat_engine.as_deref()).await,
    };

    if engine.is_running() {
        forget_unfinished_setup(app);
    }
    Ok(engine)
}

pub fn forget_unfinished_setup(app: &AppHandle) {
    let Some(setup) = app.try_state::<CurrentEngineSetup>() else {
        return;
    };
    setup.forget_unfinished(|| {
        if !is_setup_remembered() {
            return;
        }
        if let Err(e) = remember_setup(false) {
            warn!("Failed to forget the unfinished setup of Nookat Engine: {e}");
        }
    });
}

async fn connect_to_the_nookat_engine(app: &AppHandle, endpoint: String) -> Result<Engine, String> {
    match reachability::connect_to(&endpoint, ANSWER_TIMEOUT).await {
        Ok(docker) => {
            debug!("Connected to Nookat Engine at {}", endpoint);
            Ok(Engine::running(docker, endpoint))
        }
        Err(failure) => {
            let reason = nookat_engine_unreachable(
                failure,
                is_setup_unfinished(app),
                installed_managed_colima(app).await,
            )?;
            debug!("Nookat Engine is unreachable: {:?}", reason);
            Ok(Engine::unreachable(reason))
        }
    }
}

struct EngineSearch {
    docker_cli: bool,
    answering: Option<(Docker, String)>,
    failures: Vec<(String, EndpointFailure)>,
}

async fn search_for_an_engine(app: &AppHandle, nookat_engine: Option<&str>) -> EngineSearch {
    let docker_cli = is_docker_command_available(app).await.unwrap_or(false);
    let context_endpoints = if docker_cli {
        get_docker_context_endpoints(app, docker_context_before_nookat().as_deref())
            .await
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    let docker_host = std::env::var(DOCKER_HOST_ENV_VAR).ok();

    let endpoints = without_the_nookat_engine(
        endpoints_in_docker_cli_order(docker_host, context_endpoints),
        nookat_engine,
    );
    let mut failures = Vec::new();
    for endpoint in endpoints {
        match reachability::connect_to(&endpoint, ANSWER_TIMEOUT).await {
            Ok(docker) => {
                debug!("Connected to Docker at {}", endpoint);
                return EngineSearch {
                    docker_cli,
                    answering: Some((docker, endpoint)),
                    failures,
                };
            }
            Err(failure) => {
                debug!("Docker at {} is not reachable: {:?}", endpoint, failure);
                failures.push((endpoint, failure));
            }
        }
    }

    EngineSearch {
        docker_cli,
        answering: None,
        failures,
    }
}

fn without_the_nookat_engine(endpoints: Vec<String>, nookat_engine: Option<&str>) -> Vec<String> {
    endpoints
        .into_iter()
        .filter(|endpoint| !is_the_nookat_engine(endpoint, nookat_engine))
        .collect()
}

fn is_the_nookat_engine(endpoint: &str, nookat_engine: Option<&str>) -> bool {
    nookat_engine.is_some_and(|nookat| is_same_local_socket(endpoint, nookat))
}

fn choice_to_store(
    stored: Option<EngineChoice>,
    engine_answers: bool,
    user_has_colima_profile: bool,
) -> Option<EngineChoice> {
    let user_has_an_engine = engine_answers || user_has_colima_profile;
    (stored.is_none() && user_has_an_engine).then_some(EngineChoice::DetectedEngine)
}

async fn detect_engine(
    app: &AppHandle,
    stored_choice: Option<EngineChoice>,
    nookat_engine: Option<&str>,
) -> Engine {
    let search = search_for_an_engine(app, nookat_engine).await;
    let has_colima_profile = user_has_colima_profile();

    let new_choice = choice_to_store(
        stored_choice,
        search.answering.is_some(),
        has_colima_profile,
    );
    if let Some(Err(e)) = new_choice.map(store_choice_if_undecided) {
        warn!("Failed to store the engine choice, trying again next time: {e}");
    }

    if let Some((docker, endpoint)) = search.answering {
        return Engine::running(docker, endpoint);
    }

    let choice = stored_choice.or(new_choice);
    let reason = if offers_the_setup(choice, is_setup_unfinished(app)) {
        reason_before_a_choice(search.docker_cli, search.failures)
    } else {
        let colima = read_colima_installation(app).await;
        reason_after_a_choice(search.docker_cli, search.failures, colima)
    };
    debug!("The engine is unreachable: {:?}", reason);
    Engine::unreachable(reason)
}

fn offers_the_setup(choice: Option<EngineChoice>, setup_is_unfinished: bool) -> bool {
    choice.is_none() || setup_is_unfinished
}

fn is_setup_unfinished(app: &AppHandle) -> bool {
    let began_in_this_session = app
        .try_state::<CurrentEngineSetup>()
        .is_some_and(|setup| setup.current().is_some());
    began_in_this_session || is_setup_remembered()
}

fn reason_before_a_choice(
    docker_cli: bool,
    failures: Vec<(String, EndpointFailure)>,
) -> EngineUnreachable {
    match unreachable_reason(docker_cli, failures, None) {
        EngineUnreachable::Endpoint {
            engine,
            endpoint,
            failure,
        } => EngineUnreachable::UnchosenEndpoint {
            engine,
            endpoint,
            failure,
        },
        reason => reason,
    }
}

fn reason_after_a_choice(
    docker_cli: bool,
    failures: Vec<(String, EndpointFailure)>,
    colima: ColimaInstallation,
) -> EngineUnreachable {
    if colima.is_a_setup_that_stopped_early() {
        reason_before_a_choice(docker_cli, failures)
    } else {
        unreachable_reason(docker_cli, failures, colima.of_the_user())
    }
}

fn unreachable_reason(
    docker_cli: bool,
    failures: Vec<(String, EndpointFailure)>,
    colima: Option<InstalledColima>,
) -> EngineUnreachable {
    let endpoints_to_blame = if colima.is_some() {
        ENDPOINT_THE_DOCKER_CLI_USES
    } else {
        failures.len()
    };
    let reported = failures
        .into_iter()
        .take(endpoints_to_blame)
        .find(|(endpoint, failure)| {
            endpoint != DEFAULT_DOCKER_HOST || *failure != EndpointFailure::NothingThere
        })
        .map(|(endpoint, failure)| {
            let colima_endpoint = colima.as_ref().map(|colima| colima.endpoint.as_str());
            (
                describe_connected_engine(&endpoint, None, None, colima_endpoint),
                failure,
            )
        });

    match (colima, reported) {
        (Some(colima), None) => colima_unreachable(colima, EndpointFailure::NoAnswer),
        (Some(colima), Some((engine, failure))) if engine.is_managed_colima => {
            colima_unreachable(colima, failure)
        }
        (_, Some((engine, failure))) => EngineUnreachable::Endpoint {
            engine: engine.name,
            endpoint: engine.endpoint,
            failure,
        },
        (None, None) if docker_cli => EngineUnreachable::NoEngine,
        (None, None) => EngineUnreachable::NoDockerCli,
    }
}

fn nookat_engine_unreachable(
    failure: EndpointFailure,
    setup_is_unfinished: bool,
    installed: Result<Option<InstalledColima>, String>,
) -> Result<EngineUnreachable, String> {
    if setup_is_unfinished {
        return Ok(EngineUnreachable::NoDockerCli);
    }
    Ok(match installed? {
        None => EngineUnreachable::NoDockerCli,
        Some(colima) => colima_unreachable(colima, failure),
    })
}

fn colima_unreachable(colima: InstalledColima, failure: EndpointFailure) -> EngineUnreachable {
    match colima.vm {
        ColimaProfileStatus::Running => EngineUnreachable::Endpoint {
            engine: describe_connected_engine(&colima.endpoint, None, None, None).name,
            endpoint: colima.endpoint,
            failure,
        },
        vm => EngineUnreachable::ColimaNotRunning {
            profile: colima.profile,
            vm,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::{
        check_engine_is_unused, choice_to_store, colima_unmanaged, connection_to_a_detected_engine,
        detected_engine_behind, endpoints_in_docker_cli_order, nookat_engine_state,
        nookat_engine_unreachable, offers_the_setup, reason_after_a_choice, reason_before_a_choice,
        should_stop_vm, stop_if_unused, unreachable_reason, without_the_nookat_engine,
        ColimaInstallation, InstalledColima, COLIMA_MANAGED, DEFAULT_DOCKER_HOST,
    };
    use crate::entities::{
        ColimaProfileStatus, DetectedEngineOption, DetectedEngineState, EndpointFailure, Engine,
        EngineChoice, EngineUnreachable, NookatEngineState,
    };
    use crate::state::CurrentEngineSetup;
    use bollard::Docker;
    use std::cell::Cell;
    use std::time::Duration;

    const ORBSTACK: &str = "unix:///Users/me/.orbstack/run/docker.sock";
    const DOCKER_DESKTOP: &str = "unix:///Users/me/.docker/run/docker.sock";
    const COLIMA: &str = "unix:///Users/me/.colima/default/docker.sock";
    const NOOKAT_ENGINE: &str = "unix:///Users/me/.nookat/vm/nookat/docker.sock";

    fn endpoints(list: &[&str]) -> Vec<String> {
        list.iter().map(|endpoint| endpoint.to_string()).collect()
    }

    fn failures(list: &[(&str, EndpointFailure)]) -> Vec<(String, EndpointFailure)> {
        list.iter()
            .map(|(endpoint, failure)| (endpoint.to_string(), failure.clone()))
            .collect()
    }

    fn stopped_colima() -> Option<InstalledColima> {
        Some(InstalledColima {
            endpoint: COLIMA.to_string(),
            profile: "default".to_string(),
            vm: ColimaProfileStatus::Stopped,
        })
    }

    fn running_colima() -> Option<InstalledColima> {
        Some(InstalledColima {
            endpoint: COLIMA.to_string(),
            profile: "default".to_string(),
            vm: ColimaProfileStatus::Running,
        })
    }

    fn colima_does_not_answer(failure: EndpointFailure) -> EngineUnreachable {
        EngineUnreachable::Endpoint {
            engine: "Colima".to_string(),
            endpoint: COLIMA.to_string(),
            failure,
        }
    }

    fn colima_not_running() -> EngineUnreachable {
        EngineUnreachable::ColimaNotRunning {
            profile: "default".to_string(),
            vm: ColimaProfileStatus::Stopped,
        }
    }

    fn nothing_at_the_default_socket() -> Vec<(String, EndpointFailure)> {
        failures(&[(DEFAULT_DOCKER_HOST, EndpointFailure::NothingThere)])
    }

    #[test]
    fn without_the_docker_cli_and_an_engine_nothing_is_installed() {
        assert_eq!(
            unreachable_reason(false, nothing_at_the_default_socket(), None),
            EngineUnreachable::NoDockerCli
        );
    }

    #[test]
    fn with_the_docker_cli_but_nothing_at_the_default_socket_there_is_no_engine() {
        assert_eq!(
            unreachable_reason(true, nothing_at_the_default_socket(), None),
            EngineUnreachable::NoEngine
        );
    }

    #[test]
    fn names_the_engine_the_docker_context_points_at() {
        let reason = unreachable_reason(
            true,
            failures(&[
                (DOCKER_DESKTOP, EndpointFailure::NothingThere),
                (DEFAULT_DOCKER_HOST, EndpointFailure::NothingThere),
            ]),
            None,
        );

        assert_eq!(
            reason,
            EngineUnreachable::Endpoint {
                engine: "Docker Desktop".to_string(),
                endpoint: DOCKER_DESKTOP.to_string(),
                failure: EndpointFailure::NothingThere,
            }
        );
    }

    #[test]
    fn a_default_socket_that_fails_for_another_reason_is_reported() {
        let reason = unreachable_reason(
            true,
            failures(&[(DEFAULT_DOCKER_HOST, EndpointFailure::PermissionDenied)]),
            None,
        );

        assert_eq!(
            reason,
            EngineUnreachable::Endpoint {
                engine: "Docker Engine".to_string(),
                endpoint: DEFAULT_DOCKER_HOST.to_string(),
                failure: EndpointFailure::PermissionDenied,
            }
        );
    }

    fn nookat_engine(vm: ColimaProfileStatus) -> Option<InstalledColima> {
        Some(InstalledColima {
            endpoint: NOOKAT_ENGINE.to_string(),
            profile: "nookat".to_string(),
            vm,
        })
    }

    #[test]
    fn a_nookat_engine_that_is_not_installed_asks_to_set_it_up() {
        assert_eq!(
            nookat_engine_unreachable(EndpointFailure::NothingThere, false, Ok(None)),
            Ok(EngineUnreachable::NoDockerCli)
        );
    }

    #[test]
    fn an_unfinished_setup_of_a_chosen_nookat_engine_stays_on_offer() {
        for installed in [
            Ok(nookat_engine(ColimaProfileStatus::Missing)),
            Ok(nookat_engine(ColimaProfileStatus::Stopped)),
            Ok(nookat_engine(ColimaProfileStatus::Running)),
            Err("colima list failed".to_string()),
        ] {
            assert_eq!(
                nookat_engine_unreachable(EndpointFailure::NothingThere, true, installed),
                Ok(EngineUnreachable::NoDockerCli)
            );
        }
    }

    #[test]
    fn a_nookat_engine_without_a_running_vm_can_be_started() {
        for vm in [
            ColimaProfileStatus::Missing,
            ColimaProfileStatus::Stopped,
            ColimaProfileStatus::Broken,
        ] {
            assert_eq!(
                nookat_engine_unreachable(
                    EndpointFailure::NothingThere,
                    false,
                    Ok(nookat_engine(vm))
                ),
                Ok(EngineUnreachable::ColimaNotRunning {
                    profile: "nookat".to_string(),
                    vm,
                })
            );
        }
    }

    #[test]
    fn a_nookat_engine_that_runs_without_answering_reports_how_its_socket_failed() {
        assert_eq!(
            nookat_engine_unreachable(
                EndpointFailure::Refused,
                false,
                Ok(nookat_engine(ColimaProfileStatus::Running))
            ),
            Ok(EngineUnreachable::Endpoint {
                engine: "Nookat Engine".to_string(),
                endpoint: NOOKAT_ENGINE.to_string(),
                failure: EndpointFailure::Refused,
            })
        );
    }

    #[test]
    fn a_stopped_colima_explains_an_empty_default_socket() {
        assert_eq!(
            unreachable_reason(true, nothing_at_the_default_socket(), stopped_colima()),
            colima_not_running()
        );
    }

    #[test]
    fn a_stopped_colima_explains_its_own_socket_refusing() {
        let reason = unreachable_reason(
            true,
            failures(&[
                (COLIMA, EndpointFailure::Refused),
                (DEFAULT_DOCKER_HOST, EndpointFailure::NothingThere),
            ]),
            stopped_colima(),
        );

        assert_eq!(reason, colima_not_running());
    }

    #[test]
    fn a_stopped_colima_wins_over_a_context_that_is_not_the_current_one() {
        let reason = unreachable_reason(
            true,
            failures(&[
                (DEFAULT_DOCKER_HOST, EndpointFailure::NothingThere),
                (DOCKER_DESKTOP, EndpointFailure::NothingThere),
            ]),
            stopped_colima(),
        );

        assert_eq!(reason, colima_not_running());
    }

    #[test]
    fn a_colima_that_runs_before_its_docker_answers_does_not_look_like_a_mac_without_an_engine() {
        for docker_cli in [true, false] {
            assert_eq!(
                unreachable_reason(
                    docker_cli,
                    nothing_at_the_default_socket(),
                    running_colima()
                ),
                colima_does_not_answer(EndpointFailure::NoAnswer)
            );
        }
    }

    #[test]
    fn a_running_colima_reports_how_its_own_socket_failed() {
        let reason = unreachable_reason(
            true,
            failures(&[
                (COLIMA, EndpointFailure::Refused),
                (DEFAULT_DOCKER_HOST, EndpointFailure::NothingThere),
            ]),
            running_colima(),
        );

        assert_eq!(reason, colima_does_not_answer(EndpointFailure::Refused));
    }

    #[test]
    fn a_running_colima_wins_over_a_context_that_is_not_the_current_one() {
        let reason = unreachable_reason(
            true,
            failures(&[
                (DEFAULT_DOCKER_HOST, EndpointFailure::NothingThere),
                (DOCKER_DESKTOP, EndpointFailure::NothingThere),
            ]),
            running_colima(),
        );

        assert_eq!(reason, colima_does_not_answer(EndpointFailure::NoAnswer));
    }

    #[test]
    fn the_current_context_pointing_at_another_engine_wins_over_a_stopped_colima() {
        let reason = unreachable_reason(
            true,
            failures(&[
                (DOCKER_DESKTOP, EndpointFailure::NothingThere),
                (COLIMA, EndpointFailure::Refused),
            ]),
            stopped_colima(),
        );

        assert_eq!(
            reason,
            EngineUnreachable::Endpoint {
                engine: "Docker Desktop".to_string(),
                endpoint: DOCKER_DESKTOP.to_string(),
                failure: EndpointFailure::NothingThere,
            }
        );
    }

    #[test]
    fn an_answering_engine_is_stored_as_the_detected_one_with_or_without_a_colima_profile() {
        for has_profile in [true, false] {
            assert_eq!(
                choice_to_store(None, true, has_profile),
                Some(EngineChoice::DetectedEngine)
            );
        }
    }

    #[test]
    fn a_colima_profile_without_an_answer_keeps_the_user_on_the_detected_engine() {
        assert_eq!(
            choice_to_store(None, false, true),
            Some(EngineChoice::DetectedEngine)
        );
    }

    #[test]
    fn without_an_answer_and_a_profile_the_choice_stays_open() {
        assert_eq!(choice_to_store(None, false, false), None);
    }

    #[test]
    fn detection_never_replaces_a_stored_choice() {
        for stored in [EngineChoice::NookatEngine, EngineChoice::DetectedEngine] {
            for (answers, has_profile) in
                [(true, true), (true, false), (false, true), (false, false)]
            {
                assert_eq!(choice_to_store(Some(stored), answers, has_profile), None);
            }
        }
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn without_a_managed_engine_there_is_never_a_choice_to_store() {
        let choice = super::engine_choice();

        assert_eq!(choice, Some(EngineChoice::DetectedEngine));
        assert_eq!(choice_to_store(choice, true, true), None);
        assert_eq!(super::nookat_engine_endpoint(), None);
    }

    #[test]
    fn before_a_choice_a_mac_without_an_engine_keeps_its_two_reasons() {
        assert_eq!(
            reason_before_a_choice(false, nothing_at_the_default_socket()),
            EngineUnreachable::NoDockerCli
        );
        assert_eq!(
            reason_before_a_choice(true, nothing_at_the_default_socket()),
            EngineUnreachable::NoEngine
        );
    }

    #[test]
    fn before_a_choice_an_engine_that_does_not_answer_is_named_as_not_chosen() {
        assert_eq!(
            reason_before_a_choice(
                true,
                failures(&[
                    (DEFAULT_DOCKER_HOST, EndpointFailure::NothingThere),
                    (DOCKER_DESKTOP, EndpointFailure::Refused),
                ])
            ),
            EngineUnreachable::UnchosenEndpoint {
                engine: "Docker Desktop".to_string(),
                endpoint: DOCKER_DESKTOP.to_string(),
                failure: EndpointFailure::Refused,
            }
        );
    }

    #[test]
    fn the_setup_is_on_offer_until_a_choice_and_while_one_is_unfinished() {
        let detected = Some(EngineChoice::DetectedEngine);

        assert!(offers_the_setup(None, false));
        assert!(offers_the_setup(detected, true));
        assert!(!offers_the_setup(detected, false));
    }

    fn only_nookat_programs(
        installed: Option<InstalledColima>,
        nookat_engine_has_a_vm: bool,
    ) -> ColimaInstallation {
        ColimaInstallation {
            installed,
            has_only_nookat_programs: true,
            nookat_engine_has_a_vm,
        }
    }

    fn colima_with(vm: ColimaProfileStatus) -> Option<InstalledColima> {
        stopped_colima().map(|colima| InstalledColima { vm, ..colima })
    }

    fn a_stopped_orbstack() -> Vec<(String, EndpointFailure)> {
        failures(&[
            (ORBSTACK, EndpointFailure::NothingThere),
            (DEFAULT_DOCKER_HOST, EndpointFailure::NothingThere),
        ])
    }

    #[test]
    fn next_to_a_nookat_engine_with_a_vm_its_programs_explain_nothing() {
        for installed in [None, colima_with(ColimaProfileStatus::Missing)] {
            assert_eq!(
                reason_after_a_choice(
                    true,
                    a_stopped_orbstack(),
                    only_nookat_programs(installed, true)
                ),
                EngineUnreachable::Endpoint {
                    engine: "OrbStack".to_string(),
                    endpoint: ORBSTACK.to_string(),
                    failure: EndpointFailure::NothingThere,
                }
            );
        }
        assert_eq!(
            reason_after_a_choice(
                true,
                nothing_at_the_default_socket(),
                only_nookat_programs(colima_with(ColimaProfileStatus::Missing), true)
            ),
            EngineUnreachable::NoEngine
        );
    }

    #[test]
    fn programs_left_by_a_setup_without_a_vm_keep_it_on_offer() {
        for installed in [None, colima_with(ColimaProfileStatus::Missing)] {
            assert_eq!(
                reason_after_a_choice(
                    true,
                    a_stopped_orbstack(),
                    only_nookat_programs(installed, false)
                ),
                EngineUnreachable::UnchosenEndpoint {
                    engine: "OrbStack".to_string(),
                    endpoint: ORBSTACK.to_string(),
                    failure: EndpointFailure::NothingThere,
                }
            );
        }
    }

    #[test]
    fn a_colima_of_the_user_gives_the_same_reasons_with_and_without_a_nookat_engine() {
        for nookat_engine_has_a_vm in [true, false] {
            for vm in [
                ColimaProfileStatus::Missing,
                ColimaProfileStatus::Stopped,
                ColimaProfileStatus::Broken,
                ColimaProfileStatus::Running,
            ] {
                assert_eq!(
                    reason_after_a_choice(
                        true,
                        nothing_at_the_default_socket(),
                        ColimaInstallation {
                            installed: colima_with(vm),
                            has_only_nookat_programs: false,
                            nookat_engine_has_a_vm,
                        }
                    ),
                    unreachable_reason(true, nothing_at_the_default_socket(), colima_with(vm))
                );
            }
        }
    }

    #[test]
    fn a_vm_in_a_folder_nookat_does_not_know_still_counts_as_a_colima_of_the_user() {
        for nookat_engine_has_a_vm in [true, false] {
            assert_eq!(
                reason_after_a_choice(
                    true,
                    nothing_at_the_default_socket(),
                    only_nookat_programs(stopped_colima(), nookat_engine_has_a_vm)
                ),
                colima_not_running()
            );
        }
    }

    #[test]
    fn the_programs_of_nookat_without_a_vm_of_the_user_are_not_a_colima_of_the_user() {
        let belongs_to_the_user = |installed, has_only_nookat_programs| {
            ColimaInstallation {
                installed,
                has_only_nookat_programs,
                nookat_engine_has_a_vm: true,
            }
            .of_the_user()
            .is_some()
        };

        assert!(!belongs_to_the_user(
            colima_with(ColimaProfileStatus::Missing),
            true
        ));
        assert!(!belongs_to_the_user(None, true));
        assert!(!belongs_to_the_user(None, false));
        assert!(belongs_to_the_user(
            colima_with(ColimaProfileStatus::Missing),
            false
        ));
        assert!(belongs_to_the_user(stopped_colima(), true));
        assert!(belongs_to_the_user(running_colima(), true));
    }

    #[test]
    fn the_nookat_engine_is_set_up_once_it_has_a_vm_and_stopped_unless_that_runs() {
        for (vm, state) in [
            (None, NookatEngineState::NotSetUp),
            (
                Some(ColimaProfileStatus::Missing),
                NookatEngineState::NotSetUp,
            ),
            (
                Some(ColimaProfileStatus::Running),
                NookatEngineState::Running,
            ),
            (
                Some(ColimaProfileStatus::Stopped),
                NookatEngineState::Stopped,
            ),
            (
                Some(ColimaProfileStatus::Broken),
                NookatEngineState::Stopped,
            ),
            (
                Some(ColimaProfileStatus::Unknown),
                NookatEngineState::Stopped,
            ),
        ] {
            assert_eq!(nookat_engine_state(vm), state, "{vm:?}");
        }
    }

    #[test]
    fn without_a_stopped_or_failing_engine_there_is_no_detected_engine() {
        for reason in [EngineUnreachable::NoEngine, EngineUnreachable::NoDockerCli] {
            assert_eq!(detected_engine_behind(reason, COLIMA), None);
        }
    }

    #[test]
    fn a_colima_that_is_not_running_is_the_stopped_detected_engine() {
        for endpoint in [COLIMA, "unix:///custom/colima/default/docker.sock"] {
            assert_eq!(
                detected_engine_behind(colima_not_running(), endpoint),
                Some(DetectedEngineOption {
                    name: "Colima".to_string(),
                    endpoint: endpoint.to_string(),
                    state: DetectedEngineState::Stopped,
                    is_managed_colima: true,
                })
            );
        }
    }

    #[test]
    fn the_failure_of_an_endpoint_tells_a_stopped_engine_from_one_that_does_not_answer() {
        for (failure, state) in [
            (EndpointFailure::NothingThere, DetectedEngineState::Stopped),
            (EndpointFailure::Refused, DetectedEngineState::Stopped),
            (EndpointFailure::NoAnswer, DetectedEngineState::NotAnswering),
            (
                EndpointFailure::PermissionDenied,
                DetectedEngineState::NotAnswering,
            ),
            (
                EndpointFailure::Failed {
                    error: "broken pipe".to_string(),
                },
                DetectedEngineState::NotAnswering,
            ),
        ] {
            for (endpoint, name, is_managed_colima) in
                [(ORBSTACK, "OrbStack", false), (COLIMA, "Colima", true)]
            {
                assert_eq!(
                    detected_engine_behind(
                        EngineUnreachable::Endpoint {
                            engine: name.to_string(),
                            endpoint: endpoint.to_string(),
                            failure: failure.clone(),
                        },
                        COLIMA
                    ),
                    Some(DetectedEngineOption {
                        name: name.to_string(),
                        endpoint: endpoint.to_string(),
                        state,
                        is_managed_colima,
                    })
                );
            }
        }
    }

    #[test]
    fn a_connection_counts_as_detected_unless_it_leads_to_the_nookat_engine() {
        let connected_to = |endpoint: &str| {
            let docker = Docker::connect_with_host("tcp://127.0.0.1:2375").expect("valid endpoint");
            Engine::running(docker, endpoint.to_string())
        };
        let detected = |engine: Option<&Engine>| {
            connection_to_a_detected_engine(engine, Some(NOOKAT_ENGINE))
                .map(|(_, endpoint)| endpoint.to_string())
        };

        assert_eq!(
            detected(Some(&connected_to(ORBSTACK))),
            Some(ORBSTACK.to_string())
        );
        assert_eq!(detected(Some(&connected_to(NOOKAT_ENGINE))), None);
        assert_eq!(
            detected(Some(&Engine::unreachable(EngineUnreachable::NoEngine))),
            None
        );
        assert_eq!(detected(None), None);
    }

    #[cfg(unix)]
    mod answering_engines {
        use super::super::describe_answering_engine;
        use super::{DetectedEngineOption, DetectedEngineState, Docker};
        use crate::services::fake_docker_daemon::{http_response, serve_daemon};

        async fn describe(
            status: &'static str,
            info: &'static str,
        ) -> (DetectedEngineOption, String) {
            let dir = tempfile::tempdir().expect("temporary directory");
            let socket = dir.path().join("docker.sock");
            serve_daemon(&socket, move |_| {
                http_response(status, "application/json", info)
            });
            let endpoint = format!("unix://{}", socket.display());
            let docker = Docker::connect_with_host(&endpoint).expect("valid endpoint");

            let engine = describe_answering_engine(&docker, &endpoint, &endpoint).await;
            (engine, endpoint)
        }

        #[tokio::test]
        async fn an_engine_that_answers_runs_and_is_named_by_its_info() {
            let (engine, endpoint) = describe(
                "200 OK",
                r#"{"OperatingSystem":"Ubuntu 24.04.3 LTS","Name":"colima-work"}"#,
            )
            .await;

            assert_eq!(
                engine,
                DetectedEngineOption {
                    name: "Colima (work)".to_string(),
                    endpoint,
                    state: DetectedEngineState::Running,
                    is_managed_colima: true,
                }
            );
        }

        #[tokio::test]
        async fn an_engine_whose_info_fails_runs_and_is_named_by_its_endpoint() {
            let (engine, endpoint) =
                describe("500 Internal Server Error", r#"{"message":"locked"}"#).await;

            assert_eq!(
                engine,
                DetectedEngineOption {
                    name: "Docker Engine".to_string(),
                    endpoint,
                    state: DetectedEngineState::Running,
                    is_managed_colima: true,
                }
            );
        }
    }

    #[test]
    fn the_engine_in_use_is_never_stopped_as_an_unused_one() {
        let in_use = Err("Nookat uses this engine now, so it was not stopped.".to_string());

        for setup_runs in [true, false] {
            for (engine, choice) in [
                (EngineChoice::NookatEngine, Some(EngineChoice::NookatEngine)),
                (
                    EngineChoice::DetectedEngine,
                    Some(EngineChoice::DetectedEngine),
                ),
                (EngineChoice::DetectedEngine, None),
            ] {
                assert_eq!(check_engine_is_unused(engine, choice, setup_runs), in_use);
            }
        }
    }

    #[test]
    fn the_nookat_engine_is_not_stopped_while_its_setup_runs() {
        for choice in [Some(EngineChoice::DetectedEngine), None] {
            assert_eq!(
                check_engine_is_unused(EngineChoice::NookatEngine, choice, true),
                Err("Nookat Engine is being set up, so it was not stopped.".to_string())
            );
        }
    }

    #[test]
    fn the_engine_that_nookat_does_not_use_may_be_stopped() {
        for choice in [Some(EngineChoice::DetectedEngine), None] {
            assert_eq!(
                check_engine_is_unused(EngineChoice::NookatEngine, choice, false),
                Ok(())
            );
        }
        for setup_runs in [true, false] {
            assert_eq!(
                check_engine_is_unused(
                    EngineChoice::DetectedEngine,
                    Some(EngineChoice::NookatEngine),
                    setup_runs
                ),
                Ok(())
            );
        }
    }

    #[tokio::test]
    async fn a_stop_that_waited_for_a_switch_sees_the_new_choice() {
        let setup = CurrentEngineSetup::default();
        let choice = Cell::new(EngineChoice::DetectedEngine);
        let switch = setup.exclude_other_engine_changes().await;
        let mut stopping = std::pin::pin!(stop_if_unused(
            EngineChoice::NookatEngine,
            &setup,
            || Ok(Some(choice.get())),
            || async { panic!("the engine in use is never stopped") },
        ));

        let waited = tokio::time::timeout(Duration::from_millis(50), &mut stopping).await;
        assert!(waited.is_err());
        choice.set(EngineChoice::NookatEngine);
        drop(switch);

        assert_eq!(
            stopping.await,
            Err("Nookat uses this engine now, so it was not stopped.".to_string())
        );
    }

    #[tokio::test]
    async fn the_choice_does_not_change_until_a_stop_has_ended() {
        let setup = CurrentEngineSetup::default();
        let stopped = Cell::new(false);
        let stop = stop_if_unused(
            EngineChoice::NookatEngine,
            &setup,
            || Ok(None),
            || async {
                tokio::time::sleep(Duration::from_millis(50)).await;
                stopped.set(true);
                Ok(())
            },
        );
        let store_choice = |_| {
            assert!(stopped.get());
            Ok(())
        };
        let switch = setup.switch_engine(store_choice, || async {});

        assert_eq!(tokio::join!(stop, switch), (Ok(()), Ok(())));
    }

    #[tokio::test]
    async fn a_stop_waits_for_a_start_of_the_same_vm_and_lets_the_choice_change() {
        let setup = CurrentEngineSetup::default();
        let start = setup
            .begin_vm_start(|| Ok(EngineChoice::NookatEngine))
            .expect("a start");
        let stopped = Cell::new(false);
        let mut stopping = std::pin::pin!(stop_if_unused(
            EngineChoice::NookatEngine,
            &setup,
            || Ok(Some(EngineChoice::DetectedEngine)),
            || async {
                stopped.set(true);
                Ok(())
            },
        ));

        let waited = tokio::time::timeout(Duration::from_millis(50), &mut stopping).await;
        assert!(waited.is_err(), "the start has not ended yet");
        assert!(!stopped.get());
        let switch = setup.switch_engine(|_| Ok(()), || async {});
        let switched = tokio::time::timeout(Duration::from_secs(1), switch).await;
        assert_eq!(switched, Ok(Ok(())));

        drop(start);
        assert_eq!(stopping.await, Ok(()));
        assert!(stopped.get());
    }

    #[tokio::test]
    async fn a_stop_that_waited_for_a_start_sees_the_new_choice() {
        let setup = CurrentEngineSetup::default();
        let choice = Cell::new(EngineChoice::DetectedEngine);
        let start = setup
            .begin_vm_start(|| Ok(EngineChoice::NookatEngine))
            .expect("a start");
        let stop = stop_if_unused(
            EngineChoice::NookatEngine,
            &setup,
            || Ok(Some(choice.get())),
            || async { panic!("the engine in use is never stopped") },
        );
        let switch_back = async {
            choice.set(EngineChoice::NookatEngine);
            drop(start);
        };

        let (stopped, ()) = tokio::join!(stop, switch_back);

        assert_eq!(
            stopped,
            Err("Nookat uses this engine now, so it was not stopped.".to_string())
        );
    }

    #[tokio::test]
    async fn a_start_of_the_other_vm_does_not_delay_a_stop() {
        let stop = tokio::spawn(async {
            let setup = CurrentEngineSetup::default();
            let _start = setup
                .begin_vm_start(|| Ok(EngineChoice::DetectedEngine))
                .expect("a start");
            stop_if_unused(
                EngineChoice::NookatEngine,
                &setup,
                || Ok(Some(EngineChoice::DetectedEngine)),
                || async { Ok(()) },
            )
            .await
        });

        let stopped = tokio::time::timeout(Duration::from_secs(1), stop)
            .await
            .expect("no wait for the other start")
            .expect("a stop without a panic");

        assert_eq!(stopped, Ok(()));
    }

    #[test]
    fn the_detection_skips_the_socket_of_the_nookat_engine() {
        let found = endpoints(&[NOOKAT_ENGINE, DOCKER_DESKTOP, DEFAULT_DOCKER_HOST]);

        assert_eq!(
            without_the_nookat_engine(found.clone(), Some(NOOKAT_ENGINE)),
            endpoints(&[DOCKER_DESKTOP, DEFAULT_DOCKER_HOST])
        );
        assert_eq!(without_the_nookat_engine(found.clone(), None), found);
    }

    #[cfg(unix)]
    #[test]
    fn the_detection_skips_a_link_to_the_nookat_engine_whether_it_runs_or_not() {
        let dir = tempfile::tempdir().expect("temporary directory");
        let vm = dir.path().join("vm");
        std::fs::create_dir(&vm).expect("folder of the VM");
        let socket = vm.join("docker.sock");
        let link = dir.path().join("docker.sock");
        std::os::unix::fs::symlink("vm/docker.sock", &link).expect("link created");
        let endpoint = |path: &std::path::Path| format!("unix://{}", path.display());
        let tried = || {
            without_the_nookat_engine(
                vec![endpoint(&link), DOCKER_DESKTOP.to_string()],
                Some(&endpoint(&socket)),
            )
        };

        assert_eq!(tried(), endpoints(&[DOCKER_DESKTOP]));

        std::fs::write(&socket, "").expect("socket placeholder created");
        assert_eq!(tried(), endpoints(&[DOCKER_DESKTOP]));
    }

    #[test]
    fn tries_docker_host_then_the_contexts_then_the_default_socket() {
        let order = endpoints_in_docker_cli_order(
            Some("tcp://127.0.0.1:23750".to_string()),
            endpoints(&[
                "unix:///Users/me/.colima/default/docker.sock",
                "unix:///Users/me/.orbstack/run/docker.sock",
            ]),
        );

        assert_eq!(
            order,
            endpoints(&[
                "tcp://127.0.0.1:23750",
                "unix:///Users/me/.colima/default/docker.sock",
                "unix:///Users/me/.orbstack/run/docker.sock",
                DEFAULT_DOCKER_HOST,
            ])
        );
    }

    #[test]
    fn tries_each_endpoint_once_and_skips_empty_ones() {
        let order = endpoints_in_docker_cli_order(
            None,
            endpoints(&[
                "",
                DEFAULT_DOCKER_HOST,
                "unix:///Users/me/.orbstack/run/docker.sock",
            ]),
        );

        assert_eq!(
            order,
            endpoints(&[
                DEFAULT_DOCKER_HOST,
                "unix:///Users/me/.orbstack/run/docker.sock"
            ])
        );
    }

    #[test]
    fn stops_when_the_vm_is_running() {
        assert!(should_stop_vm(&Ok(true)));
    }

    #[test]
    fn skips_the_stop_when_the_vm_is_not_running() {
        assert!(!should_stop_vm(&Ok(false)));
    }

    #[test]
    fn attempts_the_stop_when_the_status_check_fails() {
        assert!(should_stop_vm(&Err("colima not found".to_string())));
    }

    #[test]
    fn colima_is_managed_on_macos_only() {
        assert_eq!(COLIMA_MANAGED, cfg!(target_os = "macos"));
    }

    #[test]
    fn the_unmanaged_answer_is_an_error_and_names_both_platforms() {
        let message = colima_unmanaged::<()>().expect_err("must not be Ok");
        assert!(message.contains("macOS"), "{message}");
        assert!(message.contains(std::env::consts::OS), "{message}");
    }

    #[test]
    fn tauri_commands_report_unsupported_operations_as_errors_never_as_panics() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let panicking_placeholders = ["todo", "unimplemented"].map(|name| format!("{name}!("));
        let mut offenders = Vec::new();

        let mut stack = vec![root.join("services"), root.join("handlers")];
        while let Some(path) = stack.pop() {
            let entries = std::fs::read_dir(&path).expect("readable source directory");
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    stack.push(path);
                    continue;
                }
                if path.extension().is_none_or(|ext| ext != "rs") {
                    continue;
                }
                let source = std::fs::read_to_string(&path).expect("readable source file");
                for (index, line) in source.lines().enumerate() {
                    if panicking_placeholders.iter().any(|p| line.contains(p)) {
                        offenders.push(format!("{}:{}", path.display(), index + 1));
                    }
                }
            }
        }

        assert!(
            offenders.is_empty(),
            "panicking placeholder reachable from a Tauri command: {}",
            offenders.join(", ")
        );
    }
}
