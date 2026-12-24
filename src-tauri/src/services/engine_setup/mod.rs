mod recorder;

use crate::entities::{ColimaHost, ColimaProfileStatus, ColimaVm, EngineSetup, EngineSetupStep};
use crate::services::binary_install::{
    pinned_releases, programs_are_installed, InstallEvent, ReleaseArtifact,
};
use crate::services::colima::NookatEngine;
use crate::state::{CurrentEngineSetup, RequestedEngineSetup};
use recorder::EngineSetupRecorder;
use std::future::Future;
use tracing::warn;

const MACOS_TOO_OLD: &str =
    "Nookat Engine needs macOS 13 or newer. On this Mac, use Nookat with another engine.";
const STOPPED_UNEXPECTEDLY: &str = "The setup stopped unexpectedly. Try again.";

pub trait SetupOperations: Send + Sync + 'static {
    fn read_host(&self) -> impl Future<Output = Result<ColimaHost, String>> + Send;

    fn install_programs(
        &self,
        releases: &[ReleaseArtifact],
        on_event: impl FnMut(&InstallEvent) + Send,
    ) -> impl Future<Output = Result<(), String>> + Send;

    fn describe_vm(&self) -> impl Future<Output = Result<ColimaVm, String>> + Send;

    fn start_vm(
        &self,
        vm: &ColimaVm,
        on_line: impl FnMut(&str) + Send,
    ) -> impl Future<Output = Result<(), String>> + Send;

    fn wait_for_docker(&self) -> impl Future<Output = Result<(), String>> + Send;

    fn choose_nookat_engine(&self) -> impl Future<Output = Result<(), String>> + Send;
}

struct AnnouncedProgress<A> {
    recorder: EngineSetupRecorder,
    current: CurrentEngineSetup,
    announce: A,
}

impl<A: Fn(&EngineSetup)> AnnouncedProgress<A> {
    fn change(&mut self, change: impl FnOnce(&mut EngineSetupRecorder)) {
        change(&mut self.recorder);
        if let Some(setup) = self.recorder.state_to_announce() {
            self.current.update(setup);
            (self.announce)(setup);
        }
    }
}

pub async fn start_setup(
    operations: impl SetupOperations,
    engine: NookatEngine,
    requested: RequestedEngineSetup,
    announce: impl Fn(&EngineSetup) + Clone + Send + 'static,
) -> EngineSetup {
    let current = requested.current().clone();
    let mut overlapping_answer = current.answer_of_an_overlapping_call().await;
    if let Some(setup) = current.running().or_else(|| overlapping_answer.clone()) {
        return setup;
    }

    let no_other_change = current.exclude_other_engine_changes().await;
    let start = find_start(&operations, &engine).await;
    let first_state = match &start {
        Ok(start) => EngineSetup::starting_at(start.first_step()),
        Err(failed) => failed.clone(),
    };
    if let Err(running) = current.begin(&first_state) {
        return running;
    }
    drop(no_other_change);
    *overlapping_answer = Some(first_state.clone());
    drop(overlapping_answer);

    let Ok(start) = start else {
        warn!("The setup of Nookat Engine failed: {:?}", first_state.error);
        announce(&first_state);
        return first_state;
    };

    let progress = AnnouncedProgress {
        recorder: EngineSetupRecorder::new(first_state.clone(), start.releases_to_install()),
        current: current.clone(),
        announce: announce.clone(),
    };
    let setup = tokio::spawn(run(operations, start, progress));
    tokio::spawn(async move {
        if let Err(e) = setup.await {
            warn!("The setup of Nookat Engine ended without a result: {}", e);
            if let Some(failed) = current.fail_if_running(STOPPED_UNEXPECTEDLY) {
                announce(&failed);
            }
        }
    });

    first_state
}

enum SetupStart {
    InstallPrograms(Vec<ReleaseArtifact>),
    UseInstalledPrograms(ColimaVm),
}

impl SetupStart {
    fn first_step(&self) -> EngineSetupStep {
        match self {
            Self::InstallPrograms(_) => EngineSetupStep::DownloadPrograms,
            Self::UseInstalledPrograms(vm) if is_running(vm) => EngineSetupStep::StartVm,
            Self::UseInstalledPrograms(_) => EngineSetupStep::DownloadImage,
        }
    }

    fn releases_to_install(&self) -> &[ReleaseArtifact] {
        match self {
            Self::InstallPrograms(releases) => releases,
            Self::UseInstalledPrograms(_) => &[],
        }
    }
}

async fn find_start(
    operations: &impl SetupOperations,
    engine: &NookatEngine,
) -> Result<SetupStart, EngineSetup> {
    let failed_in = |step| move |error: String| EngineSetupRecorder::failed_at(step, &error);

    let releases = operations
        .read_host()
        .await
        .and_then(|host| releases_for(&host, engine))
        .map_err(failed_in(EngineSetupStep::DownloadPrograms))?;
    if !programs_are_installed(&engine.programs_prefix(), &releases) {
        return Ok(SetupStart::InstallPrograms(releases));
    }

    operations
        .describe_vm()
        .await
        .map(SetupStart::UseInstalledPrograms)
        .map_err(failed_in(EngineSetupStep::DownloadImage))
}

fn is_running(vm: &ColimaVm) -> bool {
    vm.profile.status == ColimaProfileStatus::Running
}

fn releases_for(host: &ColimaHost, engine: &NookatEngine) -> Result<Vec<ReleaseArtifact>, String> {
    if !host.supports_vz {
        return Err(MACOS_TOO_OLD.to_string());
    }
    engine.check_socket_paths_fit()?;
    Ok(pinned_releases(host.architecture))
}

async fn run(
    operations: impl SetupOperations,
    start: SetupStart,
    mut progress: AnnouncedProgress<impl Fn(&EngineSetup) + Send>,
) {
    match set_up(&operations, start, &mut progress).await {
        Ok(()) => progress.change(EngineSetupRecorder::complete),
        Err(e) => {
            warn!("The setup of Nookat Engine failed: {}", e);
            progress.change(|recorder| recorder.fail(&e));
        }
    }
}

async fn set_up(
    operations: &impl SetupOperations,
    start: SetupStart,
    progress: &mut AnnouncedProgress<impl Fn(&EngineSetup) + Send>,
) -> Result<(), String> {
    let vm = match start {
        SetupStart::UseInstalledPrograms(vm) => vm,
        SetupStart::InstallPrograms(releases) => {
            progress.change(|recorder| recorder.begin(EngineSetupStep::DownloadPrograms));
            operations
                .install_programs(&releases, |event| {
                    progress.change(|recorder| recorder.install_event(event))
                })
                .await?;
            operations.describe_vm().await.inspect_err(|_| {
                progress.change(|recorder| recorder.begin(EngineSetupStep::DownloadImage))
            })?
        }
    };

    if !is_running(&vm) {
        progress.change(|recorder| recorder.begin(EngineSetupStep::DownloadImage));
        operations
            .start_vm(&vm, |line| {
                progress.change(|recorder| recorder.colima_line(line))
            })
            .await?;
    }

    progress.change(|recorder| recorder.begin(EngineSetupStep::StartVm));
    operations.wait_for_docker().await?;
    operations.choose_nookat_engine().await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entities::{ColimaArchitecture, ColimaProfile, EngineSetupStatus};
    use crate::services::binary_install::{bin_dir, cli_plugins_dir};
    use crate::services::colima::colima_profile;
    use std::path::{Path, PathBuf};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;
    use tempfile::TempDir;
    use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver, UnboundedSender};
    use tokio::sync::Notify;

    const WAIT: Duration = Duration::from_secs(10);
    const INSTALL: &str = "install the programs";
    const UNPACK: &str = "unpack the programs";
    const DESCRIBE: &str = "describe the VM";
    const START: &str = "start the VM";
    const DOCKER: &str = "wait for Docker";
    const CHOOSE: &str = "choose Nookat Engine";
    const PANIC: &str = "panic";
    const JOURNAL_WITH_A_RUNNING_VM: [&str; 5] = [
        DESCRIBE,
        "Running StartVm",
        DOCKER,
        CHOOSE,
        "Complete StartVm",
    ];

    const PROGRAMS_OF_0_1_12: [&str; 3] = ["colima", "limactl", "docker"];
    const PLUGINS: [&str; 2] = ["docker-compose", "docker-buildx"];

    const HOST: ColimaHost = ColimaHost {
        cpus: 12,
        memory_gib: 36.0,
        architecture: ColimaArchitecture::Aarch64,
        supports_vz: true,
    };

    fn temporary_home() -> TempDir {
        let parent_short_enough_for_sockets = if cfg!(target_os = "macos") {
            PathBuf::from("/private/tmp")
        } else {
            std::env::temp_dir()
        };
        tempfile::tempdir_in(parent_short_enough_for_sockets).unwrap()
    }

    #[derive(Clone)]
    struct FakeMac {
        home: PathBuf,
        host: ColimaHost,
        vm: ColimaProfileStatus,
        colima_output: &'static [&'static str],
        fails_to: Option<&'static str>,
        held_back: Option<(&'static str, Arc<Notify>)>,
        journal: Arc<Mutex<Vec<String>>>,
    }

    impl FakeMac {
        fn new(home: &Path) -> Self {
            Self {
                home: home.to_path_buf(),
                host: HOST,
                vm: ColimaProfileStatus::Missing,
                colima_output: &[
                    r#"level=info msg="creating and starting ..." context=vm"#,
                    r#"level=info msg="downloading disk image ..." context=vm"#,
                    r#"level=info msg="provisioning ..." context=docker"#,
                ],
                fails_to: None,
                held_back: None,
                journal: Arc::default(),
            }
        }

        fn engine(&self) -> NookatEngine {
            NookatEngine::in_home(&self.home)
        }

        fn put_programs_in_place(&self, programs: &[&str], plugins: &[&str]) {
            let prefix = self.engine().programs_prefix();
            for (dir, names) in [
                (bin_dir(&prefix), programs),
                (cli_plugins_dir(&prefix), plugins),
            ] {
                std::fs::create_dir_all(&dir).unwrap();
                for name in names {
                    std::fs::write(dir.join(name), b"program").unwrap();
                }
            }
        }

        async fn does(&self, operation: &'static str) -> Result<(), String> {
            match &self.held_back {
                Some((held, may_go_on)) if *held == operation => may_go_on.notified().await,
                _ => {}
            }
            self.journal.lock().unwrap().push(operation.to_string());
            if self.fails_to == Some(operation) {
                return Err(format!("could not {operation}"));
            }
            Ok(())
        }

        fn journal(&self) -> Vec<String> {
            std::mem::take(&mut *self.journal.lock().unwrap())
        }

        fn announce(&self, updates: &UnboundedSender<EngineSetup>, setup: &EngineSetup) {
            let state = format!("{:?} {:?}", setup.status, setup.step);
            let mut journal = self.journal.lock().unwrap();
            if journal.last() != Some(&state) {
                journal.push(state);
            }
            updates.send(setup.clone()).unwrap();
        }

        async fn start(
            &self,
            current: &CurrentEngineSetup,
        ) -> (EngineSetup, UnboundedReceiver<EngineSetup>) {
            let (sender, receiver) = unbounded_channel();
            let mac = self.clone();
            let first = start_setup(
                self.clone(),
                self.engine(),
                current.request(),
                move |setup: &EngineSetup| mac.announce(&sender, setup),
            )
            .await;
            (first, receiver)
        }

        async fn set_up(&self) -> Finished {
            self.set_up_again(&CurrentEngineSetup::default()).await
        }

        async fn set_up_again(&self, current: &CurrentEngineSetup) -> Finished {
            let (first, receiver) = self.start(current).await;
            Finished {
                first,
                updates: updates_until_the_end(receiver).await,
                journal: self.journal(),
                left: current.current(),
            }
        }
    }

    struct Finished {
        first: EngineSetup,
        updates: Vec<EngineSetup>,
        journal: Vec<String>,
        left: Option<EngineSetup>,
    }

    impl Finished {
        fn last(&self) -> &EngineSetup {
            self.updates.last().unwrap()
        }

        fn assert_failed_in(&self, step: EngineSetupStep, error: &str) {
            assert_eq!(self.last().status, EngineSetupStatus::Failed);
            assert_eq!(self.last().step, step);
            assert_eq!(self.last().error.as_deref(), Some(error));
            assert_eq!(self.left.as_ref(), Some(self.last()));
        }

        fn assert_failed_at_once_in(&self, step: EngineSetupStep, error: &str) {
            self.assert_failed_in(step, error);
            assert_eq!(self.updates.len(), 1);
            assert_eq!(&self.first, self.last());
        }
    }

    async fn updates_until_the_end(
        mut receiver: UnboundedReceiver<EngineSetup>,
    ) -> Vec<EngineSetup> {
        let mut updates = Vec::new();
        while let Some(setup) = tokio::time::timeout(WAIT, receiver.recv())
            .await
            .expect("the setup ends")
        {
            updates.push(setup);
        }
        updates
    }

    impl SetupOperations for FakeMac {
        async fn read_host(&self) -> Result<ColimaHost, String> {
            Ok(self.host.clone())
        }

        async fn install_programs(
            &self,
            releases: &[ReleaseArtifact],
            mut on_event: impl FnMut(&InstallEvent) + Send,
        ) -> Result<(), String> {
            if self.fails_to == Some(PANIC) {
                panic!("a bug in the installation");
            }
            self.does(INSTALL).await?;
            for artifact in releases {
                on_event(&InstallEvent::Downloading {
                    artifact,
                    received: artifact.download_bytes,
                    total: artifact.download_bytes,
                });
                on_event(&InstallEvent::Verified { artifact });
            }
            on_event(&InstallEvent::Unpacking);
            self.does(UNPACK).await?;
            self.put_programs_in_place(&PROGRAMS_OF_0_1_12, &PLUGINS);
            on_event(&InstallEvent::Activated);
            Ok(())
        }

        async fn describe_vm(&self) -> Result<ColimaVm, String> {
            self.does(DESCRIBE).await?;
            Ok(ColimaVm {
                profile: ColimaProfile {
                    status: self.vm,
                    ..colima_profile("nookat", None, None, &self.host)
                },
                host: self.host.clone(),
                warnings: Vec::new(),
                docker_context: None,
            })
        }

        async fn start_vm(
            &self,
            _vm: &ColimaVm,
            mut on_line: impl FnMut(&str) + Send,
        ) -> Result<(), String> {
            self.does(START).await?;
            self.colima_output.iter().for_each(|line| on_line(line));
            Ok(())
        }

        async fn wait_for_docker(&self) -> Result<(), String> {
            self.does(DOCKER).await
        }

        async fn choose_nookat_engine(&self) -> Result<(), String> {
            self.does(CHOOSE).await
        }
    }

    #[tokio::test]
    async fn an_empty_mac_goes_through_the_four_steps_and_chooses_the_engine_last() {
        let home = temporary_home();

        let finished = FakeMac::new(home.path()).set_up().await;

        assert_eq!(
            finished.journal,
            [
                "Running DownloadPrograms",
                INSTALL,
                "Running DownloadPrograms",
                "Running InstallPrograms",
                UNPACK,
                "Running InstallPrograms",
                DESCRIBE,
                "Running DownloadImage",
                START,
                "Running DownloadImage",
                "Running StartVm",
                DOCKER,
                CHOOSE,
                "Complete StartVm",
            ]
        );
        assert_eq!(
            finished.first,
            EngineSetup::starting_at(EngineSetupStep::DownloadPrograms)
        );
        assert_eq!(finished.last().error, None);
        assert_eq!(finished.left, None);
    }

    #[tokio::test]
    async fn installed_programs_are_not_downloaded_again() {
        let home = temporary_home();
        let mac = FakeMac::new(home.path());
        mac.put_programs_in_place(&PROGRAMS_OF_0_1_12, &PLUGINS);

        let finished = mac.set_up().await;

        assert_eq!(finished.first.step, EngineSetupStep::DownloadImage);
        assert_eq!(finished.updates[0].step, EngineSetupStep::DownloadImage);
        assert!(!finished.journal.contains(&INSTALL.to_string()));
        assert_eq!(finished.last().status, EngineSetupStatus::Complete);
    }

    #[tokio::test]
    async fn an_installation_without_the_docker_plugins_is_installed_as_a_whole() {
        let home = temporary_home();
        let mac = FakeMac::new(home.path());
        mac.put_programs_in_place(&PROGRAMS_OF_0_1_12, &[]);

        let finished = mac.set_up().await;

        assert_eq!(finished.updates[0].step, EngineSetupStep::DownloadPrograms);
        let total_bytes = finished
            .updates
            .iter()
            .find_map(|setup| setup.download.as_ref())
            .map(|download| download.total_bytes);
        assert_eq!(total_bytes, Some(176_097_011));
        assert_eq!(finished.last().status, EngineSetupStatus::Complete);
    }

    #[tokio::test]
    async fn a_running_vm_is_only_waited_for() {
        let home = temporary_home();
        let mac = FakeMac {
            vm: ColimaProfileStatus::Running,
            ..FakeMac::new(home.path())
        };
        mac.put_programs_in_place(&PROGRAMS_OF_0_1_12, &PLUGINS);

        let finished = mac.set_up().await;

        assert_eq!(
            finished.first,
            EngineSetup::starting_at(EngineSetupStep::StartVm)
        );
        assert_eq!(finished.journal, JOURNAL_WITH_A_RUNNING_VM);
    }

    #[tokio::test]
    async fn output_with_no_known_line_reaches_the_vm_step_once_the_start_succeeds() {
        let home = temporary_home();
        let mac = FakeMac {
            colima_output: &[r#"level=info msg="something new""#],
            ..FakeMac::new(home.path())
        };

        let finished = mac.set_up().await;

        assert_eq!(
            finished.journal[finished.journal.len() - 6..],
            [
                START,
                "Running DownloadImage",
                "Running StartVm",
                DOCKER,
                CHOOSE,
                "Complete StartVm"
            ]
        );
    }

    #[tokio::test]
    async fn a_failure_names_its_step_and_chooses_nothing() {
        for (operation, step) in [
            (INSTALL, EngineSetupStep::DownloadPrograms),
            (UNPACK, EngineSetupStep::InstallPrograms),
            (DESCRIBE, EngineSetupStep::DownloadImage),
            (START, EngineSetupStep::DownloadImage),
            (DOCKER, EngineSetupStep::StartVm),
            (CHOOSE, EngineSetupStep::StartVm),
        ] {
            let home = temporary_home();
            let mac = FakeMac {
                fails_to: Some(operation),
                ..FakeMac::new(home.path())
            };

            let finished = mac.set_up().await;

            finished.assert_failed_in(step, &format!("could not {operation}"));
            let tried_to_choose = finished.journal.contains(&CHOOSE.to_string());
            assert_eq!(tried_to_choose, operation == CHOOSE);
        }
    }

    #[tokio::test]
    async fn a_mac_older_than_macos_13_fails_before_any_operation() {
        let home = temporary_home();
        let mac = FakeMac {
            host: ColimaHost {
                supports_vz: false,
                ..HOST
            },
            ..FakeMac::new(home.path())
        };

        for programs_are_in_place in [false, true] {
            if programs_are_in_place {
                mac.put_programs_in_place(&PROGRAMS_OF_0_1_12, &PLUGINS);
            }

            let finished = mac.set_up().await;

            finished.assert_failed_at_once_in(
                EngineSetupStep::DownloadPrograms,
                "Nookat Engine needs macOS 13 or newer. On this Mac, use Nookat with another engine.",
            );
            assert_eq!(finished.journal, ["Failed DownloadPrograms"]);
        }
    }

    #[tokio::test]
    async fn a_home_too_long_for_the_sockets_fails_before_any_operation() {
        let home = temporary_home();
        let mac = FakeMac::new(&home.path().join("h".repeat(80)));

        let finished = mac.set_up().await;

        let error = finished.last().error.clone().unwrap();
        assert!(error.contains("length of socket paths"), "{error}");
        finished.assert_failed_at_once_in(EngineSetupStep::DownloadPrograms, &error);
        assert_eq!(finished.journal, ["Failed DownloadPrograms"]);
    }

    #[tokio::test]
    async fn a_vm_that_cannot_be_read_fails_at_once_when_the_programs_are_in_place() {
        let home = temporary_home();
        let mac = FakeMac {
            fails_to: Some(DESCRIBE),
            ..FakeMac::new(home.path())
        };
        mac.put_programs_in_place(&PROGRAMS_OF_0_1_12, &PLUGINS);

        let finished = mac.set_up().await;

        finished
            .assert_failed_at_once_in(EngineSetupStep::DownloadImage, "could not describe the VM");
        assert_eq!(finished.journal, [DESCRIBE, "Failed DownloadImage"]);
    }

    #[tokio::test]
    async fn a_second_call_returns_the_running_setup_and_starts_nothing() {
        let home = temporary_home();
        let may_install = Arc::new(Notify::new());
        let mac = FakeMac {
            held_back: Some((INSTALL, may_install.clone())),
            ..FakeMac::new(home.path())
        };
        let current = CurrentEngineSetup::default();

        let (first, updates) = mac.start(&current).await;
        mac.put_programs_in_place(&PROGRAMS_OF_0_1_12, &PLUGINS);
        let (second, updates_of_the_second) = mac.start(&current).await;

        assert_eq!(second, first);
        assert!(updates_until_the_end(updates_of_the_second)
            .await
            .is_empty());
        assert!(!mac.journal().contains(&DESCRIBE.to_string()));
        may_install.notify_one();
        let updates = updates_until_the_end(updates).await;
        assert_eq!(updates.last().unwrap().status, EngineSetupStatus::Complete);
        assert_eq!(mac.journal().concat().matches(INSTALL).count(), 1);
    }

    #[tokio::test]
    async fn a_click_during_the_first_checks_of_another_starts_nothing() {
        let failed = [DESCRIBE, "Failed DownloadImage"];
        for (fails_to, journal) in [
            (None, &JOURNAL_WITH_A_RUNNING_VM[..]),
            (Some(DESCRIBE), &failed),
        ] {
            let home = temporary_home();
            let may_describe = Arc::new(Notify::new());
            let mac = FakeMac {
                vm: ColimaProfileStatus::Running,
                held_back: Some((DESCRIBE, may_describe.clone())),
                fails_to,
                ..FakeMac::new(home.path())
            };
            mac.put_programs_in_place(&PROGRAMS_OF_0_1_12, &PLUGINS);
            let current = CurrentEngineSetup::default();
            let first_click = async {
                let (first, updates) = mac.start(&current).await;
                updates_until_the_end(updates).await;
                may_describe.notify_one();
                first
            };
            let release_the_first = async { may_describe.notify_one() };

            let (first, (second, updates_of_the_second), ()) =
                tokio::join!(first_click, mac.start(&current), release_the_first);

            assert_eq!(second, first);
            let updates_of_the_second = updates_until_the_end(updates_of_the_second).await;
            assert!(updates_of_the_second.is_empty());
            assert_eq!(mac.journal(), journal);
        }
    }

    #[tokio::test]
    async fn a_setup_is_remembered_and_excludes_other_changes_from_its_first_checks() {
        let home = temporary_home();
        let may_describe = Arc::new(Notify::new());
        let mac = FakeMac {
            vm: ColimaProfileStatus::Running,
            held_back: Some((DESCRIBE, may_describe.clone())),
            fails_to: Some(DOCKER),
            ..FakeMac::new(home.path())
        };
        mac.put_programs_in_place(&PROGRAMS_OF_0_1_12, &PLUGINS);
        let current = CurrentEngineSetup::default();
        let other_change = async {
            current.forget_unfinished(|| panic!("the requested setup stays remembered"));
            may_describe.notify_one();
            let _no_other_change = current.exclude_other_engine_changes().await;
            assert!(current.current().is_some());
        };

        let ((_, updates), ()) = tokio::join!(mac.start(&current), other_change);

        let updates = updates_until_the_end(updates).await;
        assert_eq!(updates.last().unwrap().status, EngineSetupStatus::Failed);
    }

    #[tokio::test]
    async fn a_setup_reads_the_vm_only_after_another_change_has_ended() {
        let home = temporary_home();
        let mac = FakeMac::new(home.path());
        mac.put_programs_in_place(&PROGRAMS_OF_0_1_12, &PLUGINS);
        let current = CurrentEngineSetup::default();
        let other_change = current.exclude_other_engine_changes().await;
        let mut starting = std::pin::pin!(mac.start(&current));

        let waited = tokio::time::timeout(Duration::from_millis(50), &mut starting).await;
        assert!(waited.is_err());
        assert!(mac.journal().is_empty());

        drop(other_change);
        let (_, updates) = starting.await;
        let updates = updates_until_the_end(updates).await;
        assert_eq!(updates.last().unwrap().status, EngineSetupStatus::Complete);
    }

    #[tokio::test]
    async fn a_new_attempt_after_a_failure_starts_clean_and_goes_on_from_there() {
        let home = temporary_home();
        let current = CurrentEngineSetup::default();
        let failing = FakeMac {
            fails_to: Some(DOCKER),
            ..FakeMac::new(home.path())
        };
        let failed = failing.set_up_again(&current).await;
        assert!(!failed.last().logs.is_empty());

        let finished = FakeMac::new(home.path()).set_up_again(&current).await;

        let clean = EngineSetup::starting_at(EngineSetupStep::DownloadImage);
        assert_eq!(finished.first, clean);
        assert_eq!(finished.updates[0], clean);
        assert_eq!(finished.last().status, EngineSetupStatus::Complete);
        assert_eq!(finished.left, None);
    }

    #[tokio::test]
    async fn a_setup_that_panics_is_failed_and_not_running() {
        let home = temporary_home();
        let mac = FakeMac {
            fails_to: Some(PANIC),
            ..FakeMac::new(home.path())
        };

        mac.set_up().await.assert_failed_in(
            EngineSetupStep::DownloadPrograms,
            "The setup stopped unexpectedly. Try again.",
        );
    }
}
