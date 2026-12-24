use super::ColimaProfileStatus;
use crate::entities::EngineChoice;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "kind")]
pub enum EngineUnreachable {
    NoDockerCli,
    NoEngine,
    ColimaNotRunning {
        choice: EngineChoice,
        profile: String,
        vm: ColimaProfileStatus,
    },
    Endpoint {
        engine: String,
        endpoint: String,
        failure: EndpointFailure,
    },
    UnchosenEndpoint {
        engine: String,
        endpoint: String,
        failure: EndpointFailure,
    },
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "kind")]
pub enum EndpointFailure {
    NothingThere,
    Refused,
    PermissionDenied,
    NoAnswer,
    Failed { error: String },
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entities::EngineStatus;
    use serde_json::json;

    #[test]
    fn sends_an_unreachable_endpoint_in_the_shape_the_frontend_reads() {
        let status = EngineStatus::Unreachable(EngineUnreachable::Endpoint {
            engine: "Docker Desktop".to_string(),
            endpoint: "unix:///Users/me/.docker/run/docker.sock".to_string(),
            failure: EndpointFailure::Failed {
                error: "broken pipe".to_string(),
            },
        });

        assert_eq!(
            serde_json::to_value(&status).expect("serializable status"),
            json!({
                "Unreachable": {
                    "kind": "Endpoint",
                    "engine": "Docker Desktop",
                    "endpoint": "unix:///Users/me/.docker/run/docker.sock",
                    "failure": { "kind": "Failed", "error": "broken pipe" }
                }
            })
        );
    }

    #[test]
    fn sends_an_endpoint_nobody_chose_with_the_fields_of_an_endpoint() {
        assert_eq!(
            serde_json::to_value(EngineStatus::Unreachable(
                EngineUnreachable::UnchosenEndpoint {
                    engine: "Docker Desktop".to_string(),
                    endpoint: "unix:///Users/me/.docker/run/docker.sock".to_string(),
                    failure: EndpointFailure::NothingThere,
                }
            ))
            .expect("serializable status"),
            json!({
                "Unreachable": {
                    "kind": "UnchosenEndpoint",
                    "engine": "Docker Desktop",
                    "endpoint": "unix:///Users/me/.docker/run/docker.sock",
                    "failure": { "kind": "NothingThere" }
                }
            })
        );
    }

    #[test]
    fn sends_a_stopped_colima_and_a_missing_engine_in_the_shape_the_frontend_reads() {
        for (choice, sent_choice) in [
            (EngineChoice::NookatEngine, "nookat_engine"),
            (EngineChoice::DetectedEngine, "detected_engine"),
        ] {
            assert_eq!(
                serde_json::to_value(EngineStatus::Unreachable(
                    EngineUnreachable::ColimaNotRunning {
                        choice,
                        profile: "nookat".to_string(),
                        vm: ColimaProfileStatus::Stopped,
                    }
                ))
                .expect("serializable status"),
                json!({
                    "Unreachable": {
                        "kind": "ColimaNotRunning",
                        "choice": sent_choice,
                        "profile": "nookat",
                        "vm": "Stopped"
                    }
                })
            );
        }
        assert_eq!(
            serde_json::to_value(EngineStatus::Unreachable(EngineUnreachable::NoDockerCli))
                .expect("serializable status"),
            json!({ "Unreachable": { "kind": "NoDockerCli" } })
        );
        assert_eq!(
            serde_json::to_value(EngineStatus::Unreachable(EngineUnreachable::NoEngine))
                .expect("serializable status"),
            json!({ "Unreachable": { "kind": "NoEngine" } })
        );
    }

    #[test]
    fn keeps_the_running_and_unknown_shapes() {
        assert_eq!(
            serde_json::to_value(EngineStatus::Unknown).expect("serializable status"),
            json!("Unknown")
        );
        assert_eq!(
            serde_json::to_value(EngineStatus::Running(crate::entities::EngineInfo::Docker))
                .expect("serializable status"),
            json!({ "Running": "Docker" })
        );
    }
}
