use crate::entities::{ColimaProfileStatus, EndpointFailure, Engine, EngineUnreachable};
use crate::services::shell::{get_docker_context_endpoints, is_docker_command_available};

use bollard::Docker;
use std::time::Duration;
use tauri::AppHandle;
use tracing::{debug, instrument};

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

    match chosen_nookat_engine_endpoint() {
        Some(endpoint) => connect_to_the_nookat_engine(app, endpoint).await,
        None => detect_engine(app).await,
    }
}

async fn connect_to_the_nookat_engine(app: &AppHandle, endpoint: String) -> Result<Engine, String> {
    match reachability::connect_to(&endpoint, ANSWER_TIMEOUT).await {
        Ok(docker) => {
            debug!("Connected to Nookat Engine at {}", endpoint);
            Ok(Engine::running(docker, endpoint))
        }
        Err(failure) => {
            let reason = nookat_engine_unreachable(failure, installed_managed_colima(app).await?);
            debug!("Nookat Engine is unreachable: {:?}", reason);
            Ok(Engine::unreachable(reason))
        }
    }
}

async fn detect_engine(app: &AppHandle) -> Result<Engine, String> {
    let docker_cli = is_docker_command_available(app).await.unwrap_or(false);
    let context_endpoints = if docker_cli {
        get_docker_context_endpoints(app).await.unwrap_or_default()
    } else {
        Vec::new()
    };
    let docker_host = std::env::var(DOCKER_HOST_ENV_VAR).ok();

    let mut failures = Vec::new();
    for endpoint in endpoints_in_docker_cli_order(docker_host, context_endpoints) {
        match reachability::connect_to(&endpoint, ANSWER_TIMEOUT).await {
            Ok(docker) => {
                debug!("Connected to Docker at {}", endpoint);
                return Ok(Engine::running(docker, endpoint));
            }
            Err(failure) => {
                debug!("Docker at {} is not reachable: {:?}", endpoint, failure);
                failures.push((endpoint, failure));
            }
        }
    }

    let stopped_colima = installed_managed_colima(app)
        .await
        .ok()
        .flatten()
        .filter(|colima| colima.vm != ColimaProfileStatus::Running);
    let reason = unreachable_reason(docker_cli, failures, stopped_colima);
    debug!("The engine is unreachable: {:?}", reason);
    Ok(Engine::unreachable(reason))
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
    installed: Option<InstalledColima>,
) -> EngineUnreachable {
    match installed {
        None => EngineUnreachable::NoDockerCli,
        Some(colima) if colima.vm == ColimaProfileStatus::Running => EngineUnreachable::Endpoint {
            engine: describe_connected_engine(&colima.endpoint, None, None, None).name,
            endpoint: colima.endpoint,
            failure,
        },
        Some(colima) => colima_not_running(colima),
    }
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
        colima_unmanaged, endpoints_in_docker_cli_order, nookat_engine_unreachable, should_stop_vm,
        unreachable_reason, InstalledColima, COLIMA_MANAGED, DEFAULT_DOCKER_HOST,
    };
    use crate::entities::{ColimaProfileStatus, EndpointFailure, EngineUnreachable};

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
            nookat_engine_unreachable(EndpointFailure::NothingThere, None),
            EngineUnreachable::NoDockerCli
        );
    }

    #[test]
    fn a_nookat_engine_without_a_running_vm_can_be_started() {
        for vm in [
            ColimaProfileStatus::Missing,
            ColimaProfileStatus::Stopped,
            ColimaProfileStatus::Broken,
        ] {
            assert_eq!(
                nookat_engine_unreachable(EndpointFailure::NothingThere, nookat_engine(vm)),
                EngineUnreachable::ColimaNotRunning {
                    profile: "nookat".to_string(),
                    vm,
                }
            );
        }
    }

    #[test]
    fn a_nookat_engine_that_runs_without_answering_reports_how_its_socket_failed() {
        assert_eq!(
            nookat_engine_unreachable(
                EndpointFailure::Refused,
                nookat_engine(ColimaProfileStatus::Running)
            ),
            EngineUnreachable::Endpoint {
                engine: "Nookat Engine".to_string(),
                endpoint: NOOKAT_ENGINE.to_string(),
                failure: EndpointFailure::Refused,
            }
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
