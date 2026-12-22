use crate::entities::containers::{ContainerNetworkSettings, MountPoint, Port};
use bollard::models::ContainerSummary;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ContainerHostConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub network_mode: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub annotations: Option<HashMap<String, String>>,
}

impl From<bollard::models::ContainerSummaryHostConfig> for ContainerHostConfig {
    fn from(host_config: bollard::models::ContainerSummaryHostConfig) -> Self {
        ContainerHostConfig {
            network_mode: host_config.network_mode,
            annotations: host_config.annotations,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, PartialOrd, Serialize, Deserialize, Eq, Ord)]
pub enum ContainerState {
    #[serde(rename = "")]
    Empty,

    #[serde(rename = "created")]
    Created,

    #[serde(rename = "running")]
    Running,

    #[serde(rename = "paused")]
    Paused,

    #[serde(rename = "restarting")]
    Restarting,

    #[serde(rename = "exited")]
    Exited,

    #[serde(rename = "removing")]
    Removing,

    #[serde(rename = "dead")]
    Dead,

    #[serde(rename = "stopping")]
    Stopping,
}

impl From<bollard::models::ContainerSummaryStateEnum> for ContainerState {
    fn from(state: bollard::models::ContainerSummaryStateEnum) -> Self {
        use bollard::models::ContainerSummaryStateEnum as Bollard;

        match state {
            Bollard::EMPTY => ContainerState::Empty,
            Bollard::CREATED => ContainerState::Created,
            Bollard::RUNNING => ContainerState::Running,
            Bollard::PAUSED => ContainerState::Paused,
            Bollard::RESTARTING => ContainerState::Restarting,
            Bollard::EXITED | Bollard::STOPPED => ContainerState::Exited,
            Bollard::REMOVING => ContainerState::Removing,
            Bollard::DEAD => ContainerState::Dead,
            Bollard::STOPPING => ContainerState::Stopping,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct Container {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub names: Option<Vec<String>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_id: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub created: Option<i64>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub ports: Option<Vec<Port>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub labels: Option<HashMap<String, String>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<ContainerState>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub host_config: Option<ContainerHostConfig>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub network_settings: Option<ContainerNetworkSettings>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub mounts: Option<Vec<MountPoint>>,
}

impl From<ContainerSummary> for Container {
    fn from(container: ContainerSummary) -> Self {
        Container {
            id: container.id,
            names: container.names,
            image: container.image,
            image_id: container.image_id,
            command: container.command,
            created: container.created,
            ports: container
                .ports
                .map(|ports| ports.into_iter().map(|port| port.into()).collect()),
            labels: container.labels,
            state: container.state.map(|state| state.into()),
            status: container.status,
            host_config: container.host_config.map(|host_config| host_config.into()),
            network_settings: container
                .network_settings
                .map(|network_settings| network_settings.into()),
            mounts: container
                .mounts
                .map(|mounts| mounts.into_iter().map(|mount| mount.into()).collect()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn listed_in_state(state: &str) -> Container {
        let summary: ContainerSummary =
            serde_json::from_value(json!({ "Id": "web-1", "State": state })).unwrap();
        summary.into()
    }

    fn state_sent_to_the_frontend(container: &Container) -> Value {
        serde_json::to_value(container).unwrap()["state"].clone()
    }

    #[test]
    fn a_podman_container_that_stopped_and_awaits_cleanup_is_exited() {
        let container = listed_in_state("stopped");

        assert_eq!(container.state, Some(ContainerState::Exited));
        assert_eq!(state_sent_to_the_frontend(&container), "exited");
    }

    #[test]
    fn every_other_engine_state_reaches_the_frontend_under_its_own_name() {
        for state in [
            "",
            "created",
            "running",
            "paused",
            "restarting",
            "exited",
            "removing",
            "dead",
            "stopping",
        ] {
            let container = listed_in_state(state);

            assert_eq!(state_sent_to_the_frontend(&container), state, "{state}");
        }
    }
}
