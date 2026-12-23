mod binary_install;
mod colima;
mod docker_info;
mod setup;
mod terminal_setup;
mod timeline;
mod unreachable;
use bollard::Docker;

pub use self::binary_install::*;
pub use self::colima::*;
pub use self::docker_info::*;
pub use self::setup::*;
pub use self::terminal_setup::*;
pub use self::timeline::*;
pub use self::unreachable::*;

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub enum EngineInfo {
    Docker,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub enum EngineStatus {
    #[default]
    Unknown,
    Running(EngineInfo),
    Unreachable(EngineUnreachable),
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct ConnectedEngine {
    pub name: String,
    pub endpoint: String,
    pub is_managed_colima: bool,
}

#[derive(Debug, Clone)]
pub struct Engine {
    pub engine_status: EngineStatus,
    pub docker: Option<Docker>,
    pub endpoint: Option<String>,
}

impl Engine {
    pub fn running(docker: Docker, endpoint: String) -> Self {
        Self {
            engine_status: EngineStatus::Running(EngineInfo::Docker),
            docker: Some(docker),
            endpoint: Some(endpoint),
        }
    }

    pub fn unreachable(reason: EngineUnreachable) -> Self {
        Self {
            engine_status: EngineStatus::Unreachable(reason),
            docker: None,
            endpoint: None,
        }
    }

    pub fn is_running(&self) -> bool {
        matches!(self.engine_status, EngineStatus::Running(_))
    }
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub enum InstallationMethod {
    Homebrew,
    Binary,
}

#[cfg(any(target_os = "macos", test))]
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct InstallationProgress {
    pub step: String,
    pub message: String,
    pub percentage: Option<u8>,
    pub logs: Vec<String>,
}

#[cfg(target_os = "macos")]
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ColimaEngineStopProgress {
    pub step: String,
    pub message: String,
    pub percentage: u8,
    pub logs: Vec<String>,
}
