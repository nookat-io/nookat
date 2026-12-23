use crate::entities::{EngineSetup, EngineSetupDownload, EngineSetupStatus, EngineSetupStep};
use crate::services::binary_install::{InstallEvent, ReleaseArtifact};
use crate::services::colima::parse_log_entry;
use crate::services::engine::KEPT_LOG_LINES;

const CREATING_THE_VM: &str = "creating and starting ...";
const DOWNLOADING_THE_IMAGE: &str = "downloading disk image ...";
const STARTING_THE_VM: &str = "starting ...";

enum DiskImage {
    NotReached,
    DownloadedUnlessAnnouncedNext,
    Downloading,
}

#[derive(PartialEq)]
struct Announced {
    status: EngineSetupStatus,
    step: EngineSetupStep,
    component: Option<String>,
    download_percent: Option<u64>,
    logged_lines: usize,
}

pub struct EngineSetupRecorder {
    setup: EngineSetup,
    total_download_bytes: u64,
    finished_download_bytes: u64,
    disk_image: DiskImage,
    logged_lines: usize,
    announced: Option<Announced>,
}

impl EngineSetupRecorder {
    pub fn new(first_state: EngineSetup, releases: &[ReleaseArtifact]) -> Self {
        Self {
            setup: first_state,
            total_download_bytes: releases.iter().map(|release| release.download_bytes).sum(),
            finished_download_bytes: 0,
            disk_image: DiskImage::NotReached,
            logged_lines: 0,
            announced: None,
        }
    }

    pub fn failed_at(step: EngineSetupStep, error: &str) -> EngineSetup {
        let mut recorder = Self::new(EngineSetup::starting_at(step), &[]);
        recorder.fail(error);
        recorder.setup
    }

    pub fn state_to_announce(&mut self) -> Option<&EngineSetup> {
        let latest = Announced {
            status: self.setup.status,
            step: self.setup.step,
            component: self
                .setup
                .download
                .as_ref()
                .map(|download| download.component.clone()),
            download_percent: self
                .setup
                .download
                .as_ref()
                .map(|download| download.received_bytes * 100 / download.total_bytes.max(1)),
            logged_lines: self.logged_lines,
        };
        if self.announced.as_ref() == Some(&latest) {
            return None;
        }
        self.announced = Some(latest);
        Some(&self.setup)
    }

    pub fn begin(&mut self, step: EngineSetupStep) {
        self.setup.step = step;
        self.setup.download = None;
    }

    pub fn install_event(&mut self, event: &InstallEvent) {
        match event {
            InstallEvent::Downloading {
                artifact, received, ..
            } => {
                let is_first_event_of_the_file = self
                    .setup
                    .download
                    .as_ref()
                    .is_none_or(|download| download.component != component_name(artifact));
                if is_first_event_of_the_file {
                    self.log(format!("[INFO] Downloading {}", artifact.url));
                }
                self.show_download(artifact, *received.min(&artifact.download_bytes));
            }
            InstallEvent::Verified { artifact } => {
                self.finished_download_bytes += artifact.download_bytes;
                self.show_download(artifact, 0);
                self.log(format!(
                    "[INFO] Verified the SHA-256 digest of {}",
                    component_name(artifact)
                ));
            }
            InstallEvent::Unpacking => {
                self.begin(EngineSetupStep::InstallPrograms);
                self.log("[INFO] Unpacking".to_string());
            }
            InstallEvent::Checked { version_output, .. } => self.log(format!(
                "[INFO] {}",
                version_output.lines().next().unwrap_or_default()
            )),
            InstallEvent::Activated => self.log("[INFO] Installed the programs".to_string()),
        }
    }

    pub fn colima_line(&mut self, line: &str) {
        self.log(line.to_string());
        if self.setup.step == EngineSetupStep::DownloadImage && self.has_the_image_after(line) {
            self.begin(EngineSetupStep::StartVm);
        }
    }

    pub fn complete(&mut self) {
        self.setup.status = EngineSetupStatus::Complete;
    }

    pub fn fail(&mut self, error: &str) {
        self.setup.fail(error);
        self.log(format!("[ERROR] {error}"));
    }

    fn has_the_image_after(&mut self, line: &str) -> bool {
        let Some(entry) = parse_log_entry(line).filter(|entry| entry.is_info) else {
            return false;
        };

        match (&self.disk_image, entry.message.as_str()) {
            (_, STARTING_THE_VM) | (DiskImage::Downloading, _) => return true,
            (_, DOWNLOADING_THE_IMAGE) => self.disk_image = DiskImage::Downloading,
            (DiskImage::DownloadedUnlessAnnouncedNext, _) => return true,
            (_, CREATING_THE_VM) => self.disk_image = DiskImage::DownloadedUnlessAnnouncedNext,
            _ => {}
        }
        false
    }

    fn show_download(&mut self, artifact: &ReleaseArtifact, received_of_this_file: u64) {
        self.setup.download = Some(EngineSetupDownload {
            component: component_name(artifact),
            received_bytes: self.finished_download_bytes + received_of_this_file,
            total_bytes: self.total_download_bytes,
        });
    }

    fn log(&mut self, line: String) {
        let logs = &mut self.setup.logs;
        logs.push(line);
        let overflow = logs.len().saturating_sub(KEPT_LOG_LINES);
        logs.drain(..overflow);
        self.logged_lines += 1;
    }
}

fn component_name(artifact: &ReleaseArtifact) -> String {
    format!("{} {}", artifact.name, artifact.version)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entities::ColimaArchitecture;
    use crate::services::binary_install::pinned_releases;

    const FIRST_START: [&str; 11] = [
        r#"time="2026-12-22T11:54:44+01:00" level=info msg="starting colima [profile=nookat]""#,
        r#"time="2026-12-22T11:54:44+01:00" level=info msg="runtime: docker""#,
        r#"time="2026-12-22T11:54:44+01:00" level=info msg="creating and starting ..." context=vm"#,
        r#"time="2026-12-22T11:54:44+01:00" level=info msg="downloading disk image ..." context=vm"#,
        r#"time="2026-12-22T11:55:44+01:00" level=info msg="Terminal is not available, proceeding without opening an editor""#,
        r#"time="2026-12-22T11:55:44+01:00" level=info msg="Starting the instance \"colima-nookat\" with internal VM driver \"vz\"""#,
        r#"time="2026-12-22T11:55:44+01:00" level=info msg="[hostagent] hostagent socket created at /Users/me/.nookat/vm/_lima/colima-nookat/ha.sock""#,
        r#"time="2026-12-22T11:55:54+01:00" level=info msg="READY. Run `limactl shell colima-nookat` to open the shell.""#,
        r#"time="2026-12-22T11:55:55+01:00" level=info msg="provisioning ..." context=docker"#,
        r#"time="2026-12-22T11:55:56+01:00" level=info msg="starting ..." context=docker"#,
        r#"time="2026-12-22T11:55:59+01:00" level=info msg=done"#,
    ];
    const ANNOUNCES_THE_IMAGE: usize = 3;

    fn recorder_at(step: EngineSetupStep) -> (Vec<ReleaseArtifact>, EngineSetupRecorder) {
        let releases = pinned_releases(ColimaArchitecture::Aarch64);
        let recorder = EngineSetupRecorder::new(EngineSetup::starting_at(step), &releases);
        (releases, recorder)
    }

    fn steps_after_each<'a>(lines: impl IntoIterator<Item = &'a str>) -> Vec<EngineSetupStep> {
        let (_, mut recorder) = recorder_at(EngineSetupStep::DownloadImage);
        lines
            .into_iter()
            .map(|line| {
                recorder.colima_line(line);
                recorder.setup.step
            })
            .collect()
    }

    fn image_steps_then_vm_steps(image: usize, vm: usize) -> Vec<EngineSetupStep> {
        [
            vec![EngineSetupStep::DownloadImage; image],
            vec![EngineSetupStep::StartVm; vm],
        ]
        .concat()
    }

    #[test]
    fn the_vm_starts_with_the_line_after_the_announced_image_download() {
        assert_eq!(
            steps_after_each(FIRST_START),
            image_steps_then_vm_steps(4, 7)
        );
    }

    #[test]
    fn the_vm_starts_with_the_line_after_its_creation_when_the_image_is_cached() {
        let without_a_download = FIRST_START
            .into_iter()
            .enumerate()
            .filter(|(index, _)| *index != ANNOUNCES_THE_IMAGE)
            .map(|(_, line)| line);

        assert_eq!(
            steps_after_each(without_a_download),
            image_steps_then_vm_steps(3, 7)
        );
    }

    #[test]
    fn a_vm_that_already_exists_starts_with_its_own_line() {
        assert_eq!(
            steps_after_each([
                FIRST_START[0],
                FIRST_START[1],
                r#"level=info msg="starting ..." context=vm"#,
            ]),
            image_steps_then_vm_steps(2, 1)
        );
    }

    #[test]
    fn a_failed_image_download_stays_a_failure_of_the_image_step() {
        let failed_download = FIRST_START[..=ANNOUNCES_THE_IMAGE].iter().copied().chain([
            r#"level=warning msg="retrying""#,
            "not a log line",
            r#"level=fatal msg="error starting vm: DNS lookup failed for host 'github.com'""#,
        ]);

        assert_eq!(
            steps_after_each(failed_download),
            image_steps_then_vm_steps(7, 0)
        );
    }

    #[test]
    fn a_failure_after_the_creation_of_the_vm_and_unknown_output_stay_in_the_image_step() {
        for lines in [
            [FIRST_START[2], r#"level=fatal msg="starting ...""#],
            [r#"level=info msg="something new""#, "plain text"],
        ] {
            assert_eq!(steps_after_each(lines), image_steps_then_vm_steps(2, 0));
        }
    }

    #[test]
    fn the_step_never_goes_back_to_the_image() {
        assert_eq!(
            steps_after_each(
                [r#"level=info msg="starting ..." context=vm"#]
                    .into_iter()
                    .chain(FIRST_START)
            ),
            image_steps_then_vm_steps(0, 12)
        );
    }

    #[test]
    fn a_download_counts_all_files_together_with_those_kept_from_an_earlier_attempt() {
        let (releases, mut recorder) = recorder_at(EngineSetupStep::DownloadPrograms);
        for artifact in &releases[..2] {
            recorder.install_event(&InstallEvent::Verified { artifact });
        }
        recorder.install_event(&InstallEvent::Downloading {
            artifact: &releases[2],
            received: 1_000,
            total: releases[2].download_bytes,
        });

        assert_eq!(
            recorder.setup.download,
            Some(EngineSetupDownload {
                component: "Docker CLI 29.10.0".to_string(),
                received_bytes: 15_656_320 + 38_328_082 + 1_000,
                total_bytes: 161_234_729,
            })
        );
        assert_eq!(
            recorder.setup.logs,
            [
                "[INFO] Verified the SHA-256 digest of Colima 0.10.3",
                "[INFO] Verified the SHA-256 digest of Lima 2.2.1",
                "[INFO] Downloading https://download.docker.com/mac/static/stable/aarch64/docker-29.10.0.tgz",
            ]
        );
    }

    #[test]
    fn announces_a_download_only_when_the_percentage_the_component_or_the_log_changes() {
        let (releases, mut recorder) = recorder_at(EngineSetupStep::DownloadPrograms);
        let mut announced_after = |event: InstallEvent| {
            recorder.install_event(&event);
            recorder.state_to_announce().is_some()
        };
        let downloading = |index: usize, received| InstallEvent::Downloading {
            artifact: &releases[index],
            received,
            total: releases[index].download_bytes,
        };

        assert!(announced_after(downloading(0, 0)));
        assert!(!announced_after(downloading(0, 1_000)));
        assert!(announced_after(downloading(0, 2_000_000)));
        assert!(!announced_after(downloading(0, 2_000_001)));
        assert!(announced_after(InstallEvent::Verified {
            artifact: &releases[0]
        }));
        assert!(announced_after(downloading(1, 0)));
    }

    #[test]
    fn unpacking_ends_the_download() {
        let (releases, mut recorder) = recorder_at(EngineSetupStep::DownloadPrograms);
        recorder.install_event(&InstallEvent::Verified {
            artifact: &releases[0],
        });

        recorder.install_event(&InstallEvent::Unpacking);

        assert_eq!(recorder.setup.step, EngineSetupStep::InstallPrograms);
        assert_eq!(recorder.setup.download, None);
    }

    #[test]
    fn a_failed_download_shows_the_error_and_no_progress() {
        let (releases, mut recorder) = recorder_at(EngineSetupStep::DownloadPrograms);
        recorder.install_event(&InstallEvent::Downloading {
            artifact: &releases[0],
            received: 1_000,
            total: releases[0].download_bytes,
        });

        recorder.fail("the disk is full");

        let failed = recorder.state_to_announce().expect("a failure to announce");
        assert_eq!(failed.status, EngineSetupStatus::Failed);
        assert_eq!(failed.step, EngineSetupStep::DownloadPrograms);
        assert_eq!(failed.download, None);
        assert_eq!(failed.error.as_deref(), Some("the disk is full"));
        assert_eq!(failed.logs.last().unwrap(), "[ERROR] the disk is full");
    }

    #[test]
    fn keeps_the_newest_log_lines_and_announces_each_of_them() {
        let (_, mut recorder) = recorder_at(EngineSetupStep::DownloadImage);

        for number in 1..=KEPT_LOG_LINES + 10 {
            recorder.colima_line(&format!("line {number}"));
            assert!(recorder.state_to_announce().is_some(), "line {number}");
        }

        assert_eq!(recorder.setup.logs.len(), KEPT_LOG_LINES);
        assert_eq!(recorder.setup.logs[0], "line 11");
    }
}
