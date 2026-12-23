use crate::entities::{
    ColimaProfileStatus, EndpointFailure, Engine, EngineChoice, EngineUnreachable,
};
use crate::services::shell::{get_docker_context_endpoints, is_docker_command_available};
use crate::state::CurrentEngineSetup;

use bollard::Docker;
use connected_engine::is_same_local_socket;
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
        if let Some(setup) = app.try_state::<CurrentEngineSetup>() {
            setup.forget_failure();
        }
    }
    Ok(engine)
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
        get_docker_context_endpoints(app).await.unwrap_or_default()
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
        .filter(|endpoint| {
            !nookat_engine.is_some_and(|nookat| is_same_local_socket(endpoint, nookat))
        })
        .collect()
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
    let installed_colima = match choice {
        Some(_) => installed_managed_colima(app).await.ok().flatten(),
        None => None,
    };
    let only_nookat_programs = are_nookat_engine_programs_installed() && !has_colima_profile;
    let reason = if offers_the_setup(
        choice,
        is_setup_unfinished(app),
        only_nookat_programs,
        installed_colima.as_ref(),
    ) {
        reason_before_a_choice(search.docker_cli, search.failures)
    } else {
        let stopped_colima =
            installed_colima.filter(|colima| colima.vm != ColimaProfileStatus::Running);
        unreachable_reason(search.docker_cli, search.failures, stopped_colima)
    };
    debug!("The engine is unreachable: {:?}", reason);
    Engine::unreachable(reason)
}

fn is_setup_unfinished(app: &AppHandle) -> bool {
    app.try_state::<CurrentEngineSetup>()
        .is_some_and(|setup| setup.current().is_some())
}

fn offers_the_setup(
    choice: Option<EngineChoice>,
    setup_is_unfinished: bool,
    only_nookat_programs: bool,
    installed_colima: Option<&InstalledColima>,
) -> bool {
    let user_has_a_vm =
        installed_colima.is_some_and(|colima| colima.vm != ColimaProfileStatus::Missing);
    let setup_left_only_programs = only_nookat_programs && !user_has_a_vm;
    choice.is_none() || setup_is_unfinished || setup_left_only_programs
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

fn unreachable_reason(
    docker_cli: bool,
    failures: Vec<(String, EndpointFailure)>,
    stopped_colima: Option<InstalledColima>,
) -> EngineUnreachable {
    let endpoints_to_blame = if stopped_colima.is_some() {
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
            let colima_endpoint = stopped_colima
                .as_ref()
                .map(|colima| colima.endpoint.as_str());
            (
                describe_connected_engine(&endpoint, None, None, colima_endpoint),
                failure,
            )
        });

    match (stopped_colima, reported) {
        (Some(colima), None) => colima_not_running(colima),
        (Some(colima), Some((engine, _))) if engine.is_managed_colima => colima_not_running(colima),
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
        Some(colima) if colima.vm == ColimaProfileStatus::Running => EngineUnreachable::Endpoint {
            engine: describe_connected_engine(&colima.endpoint, None, None, None).name,
            endpoint: colima.endpoint,
            failure,
        },
        Some(colima) => colima_not_running(colima),
    })
}

fn colima_not_running(colima: InstalledColima) -> EngineUnreachable {
    EngineUnreachable::ColimaNotRunning {
        profile: colima.profile,
        vm: colima.vm,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        choice_to_store, colima_unmanaged, endpoints_in_docker_cli_order,
        nookat_engine_unreachable, offers_the_setup, reason_before_a_choice, should_stop_vm,
        unreachable_reason, without_the_nookat_engine, InstalledColima, COLIMA_MANAGED,
        DEFAULT_DOCKER_HOST,
    };
    use crate::entities::{ColimaProfileStatus, EndpointFailure, EngineChoice, EngineUnreachable};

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

    fn installed_colima(vm: ColimaProfileStatus) -> Option<InstalledColima> {
        stopped_colima().map(|colima| InstalledColima { vm, ..colima })
    }

    fn offers_the_setup_to_a_detected_engine(
        setup_is_unfinished: bool,
        only_nookat_programs: bool,
        installed: Option<InstalledColima>,
    ) -> bool {
        offers_the_setup(
            Some(EngineChoice::DetectedEngine),
            setup_is_unfinished,
            only_nookat_programs,
            installed.as_ref(),
        )
    }

    #[test]
    fn without_a_choice_the_setup_is_on_offer() {
        assert!(offers_the_setup(None, false, false, None));
    }

    #[test]
    fn an_unfinished_setup_stays_on_offer_next_to_any_colima_of_the_user() {
        for only_nookat_programs in [true, false] {
            for installed in [
                None,
                installed_colima(ColimaProfileStatus::Missing),
                installed_colima(ColimaProfileStatus::Stopped),
            ] {
                assert!(offers_the_setup_to_a_detected_engine(
                    true,
                    only_nookat_programs,
                    installed
                ));
            }
        }
    }

    #[test]
    fn programs_left_by_a_setup_before_a_restart_keep_it_on_offer() {
        for installed in [None, installed_colima(ColimaProfileStatus::Missing)] {
            assert!(offers_the_setup_to_a_detected_engine(
                false, true, installed
            ));
        }
    }

    #[test]
    fn a_colima_of_the_user_is_followed_when_no_setup_is_unfinished() {
        for vm in [
            ColimaProfileStatus::Missing,
            ColimaProfileStatus::Stopped,
            ColimaProfileStatus::Broken,
            ColimaProfileStatus::Running,
        ] {
            assert!(!offers_the_setup_to_a_detected_engine(
                false,
                false,
                installed_colima(vm)
            ));
        }
        assert!(!offers_the_setup_to_a_detected_engine(false, false, None));
    }

    #[test]
    fn a_vm_in_a_folder_nookat_does_not_know_still_counts_as_a_colima_of_the_user() {
        for vm in [
            ColimaProfileStatus::Stopped,
            ColimaProfileStatus::Broken,
            ColimaProfileStatus::Running,
        ] {
            assert!(!offers_the_setup_to_a_detected_engine(
                false,
                true,
                installed_colima(vm)
            ));
        }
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
