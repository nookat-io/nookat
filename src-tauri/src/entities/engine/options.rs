use crate::entities::EngineChoice;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct EngineOptions {
    pub choice: Option<EngineChoice>,
    pub nookat_engine: NookatEngineOption,
    pub detected_engine: Option<DetectedEngineOption>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct NookatEngineOption {
    pub state: Option<NookatEngineState>,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq)]
pub enum NookatEngineState {
    NotSetUp,
    Running,
    Stopped,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct DetectedEngineOption {
    pub name: String,
    pub endpoint: String,
    pub state: DetectedEngineState,
    pub is_managed_colima: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq)]
pub enum DetectedEngineState {
    Running,
    Stopped,
    NotAnswering,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sends_both_engines_in_the_shape_the_frontend_reads() {
        let options = EngineOptions {
            choice: Some(EngineChoice::DetectedEngine),
            nookat_engine: NookatEngineOption {
                state: Some(NookatEngineState::Stopped),
            },
            detected_engine: Some(DetectedEngineOption {
                name: "OrbStack".to_string(),
                endpoint: "unix:///Users/me/.orbstack/run/docker.sock".to_string(),
                state: DetectedEngineState::Running,
                is_managed_colima: false,
            }),
        };

        assert_eq!(
            serde_json::to_value(options).expect("serializable options"),
            json!({
                "choice": "detected_engine",
                "nookat_engine": { "state": "Stopped" },
                "detected_engine": {
                    "name": "OrbStack",
                    "endpoint": "unix:///Users/me/.orbstack/run/docker.sock",
                    "state": "Running",
                    "is_managed_colima": false
                }
            })
        );
    }

    #[test]
    fn sends_null_for_an_open_choice_an_unknown_state_and_a_missing_engine() {
        let options = EngineOptions {
            choice: None,
            nookat_engine: NookatEngineOption { state: None },
            detected_engine: None,
        };

        assert_eq!(
            serde_json::to_value(options).expect("serializable options"),
            json!({
                "choice": null,
                "nookat_engine": { "state": null },
                "detected_engine": null
            })
        );
    }

    #[test]
    fn sends_every_state_by_its_name() {
        assert_eq!(
            serde_json::to_value([
                NookatEngineState::NotSetUp,
                NookatEngineState::Running,
                NookatEngineState::Stopped,
            ])
            .expect("serializable states"),
            json!(["NotSetUp", "Running", "Stopped"])
        );
        assert_eq!(
            serde_json::to_value([
                DetectedEngineState::Running,
                DetectedEngineState::Stopped,
                DetectedEngineState::NotAnswering,
            ])
            .expect("serializable states"),
            json!(["Running", "Stopped", "NotAnswering"])
        );
    }
}
