use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineSetupStatus {
    Running,
    Failed,
    Complete,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineSetupStep {
    DownloadPrograms,
    InstallPrograms,
    DownloadImage,
    StartVm,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct EngineSetupDownload {
    pub component: String,
    pub received_bytes: u64,
    pub total_bytes: u64,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct EngineSetup {
    pub status: EngineSetupStatus,
    pub step: EngineSetupStep,
    pub download: Option<EngineSetupDownload>,
    pub error: Option<String>,
    pub logs: Vec<String>,
}

#[cfg(any(target_os = "macos", test))]
impl EngineSetup {
    pub fn starting_at(step: EngineSetupStep) -> Self {
        Self {
            status: EngineSetupStatus::Running,
            step,
            download: None,
            error: None,
            logs: Vec::new(),
        }
    }

    pub fn fail(&mut self, error: &str) {
        self.status = EngineSetupStatus::Failed;
        self.download = None;
        self.error = Some(error.to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sends_a_running_download_in_the_shape_the_frontend_reads() {
        let setup = EngineSetup {
            download: Some(EngineSetupDownload {
                component: "Lima 2.2.1".to_string(),
                received_bytes: 21_400_000,
                total_bytes: 161_234_729,
            }),
            logs: vec!["[INFO] Downloading https://example.invalid/lima".to_string()],
            ..EngineSetup::starting_at(EngineSetupStep::DownloadPrograms)
        };

        assert_eq!(
            serde_json::to_value(setup).expect("serializable"),
            json!({
                "status": "Running",
                "step": "DownloadPrograms",
                "download": {
                    "component": "Lima 2.2.1",
                    "received_bytes": 21_400_000,
                    "total_bytes": 161_234_729
                },
                "error": null,
                "logs": ["[INFO] Downloading https://example.invalid/lima"]
            })
        );
    }

    #[test]
    fn sends_a_failure_with_the_step_that_failed() {
        let mut setup = EngineSetup::starting_at(EngineSetupStep::StartVm);
        setup.fail("Docker did not respond");

        assert_eq!(
            serde_json::to_value(setup).expect("serializable"),
            json!({
                "status": "Failed",
                "step": "StartVm",
                "download": null,
                "error": "Docker did not respond",
                "logs": []
            })
        );
    }

    #[test]
    fn names_every_step_and_status_as_the_frontend_does() {
        let steps = [
            EngineSetupStep::DownloadPrograms,
            EngineSetupStep::InstallPrograms,
            EngineSetupStep::DownloadImage,
            EngineSetupStep::StartVm,
        ];

        assert_eq!(
            serde_json::to_value(steps).expect("serializable"),
            json!([
                "DownloadPrograms",
                "InstallPrograms",
                "DownloadImage",
                "StartVm"
            ])
        );
        assert_eq!(
            serde_json::to_value(EngineSetupStatus::Complete).expect("serializable"),
            json!("Complete")
        );
    }
}
