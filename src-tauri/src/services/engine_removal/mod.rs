mod folders;
mod processes;

use crate::entities::EngineRemoval;
use crate::services::colima::NookatEngine;
use crate::state::CurrentEngineSetup;
use std::future::Future;
use tracing::instrument;

pub use folders::delete_programs;

pub trait RemovalOperations {
    fn disconnect_terminal(&self) -> impl Future<Output = Result<(), String>> + Send;

    fn delete_vm(&self) -> impl Future<Output = Result<(), String>> + Send;

    fn forget_the_engine(&self) -> impl Future<Output = Result<(), String>> + Send;

    fn delete_programs(&self) -> impl Future<Output = Result<EngineRemoval, String>> + Send;
}

pub async fn remove(
    operations: &impl RemovalOperations,
    setup: &CurrentEngineSetup,
) -> Result<EngineRemoval, String> {
    let _no_other_change = setup.exclude_other_engine_changes().await;
    let _deletion = setup.begin_vm_deletion()?;

    operations.disconnect_terminal().await?;
    operations.delete_vm().await?;
    operations.forget_the_engine().await?;
    setup.forget_failure();
    operations.delete_programs().await
}

pub async fn delete_vm_for_a_new_setup(
    operations: &impl RemovalOperations,
    setup: &CurrentEngineSetup,
) -> Result<(), String> {
    let _no_other_change = setup.exclude_other_engine_changes().await;
    let _deletion = setup.begin_vm_deletion()?;

    operations.delete_vm().await
}

#[instrument(skip_all, err)]
pub async fn delete_vm(engine: &NookatEngine) -> Result<(), String> {
    processes::end_programs_of(engine).await?;
    folders::delete_vm_folder(engine).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entities::{EngineChoice, EngineSetup, EngineSetupStep};
    use rustix::process::Signal;
    use std::fs;
    use std::os::unix::process::ExitStatusExt;
    use std::process::Command;
    use std::sync::Mutex;
    use std::time::Duration;
    use tokio::sync::Notify;

    const TERMINAL: &str = "disconnect the terminal";
    const VM: &str = "delete the VM";
    const FORGET: &str = "forget the engine";
    const PROGRAMS: &str = "delete the programs";

    #[derive(Default)]
    struct FakeOperations {
        journal: Mutex<Vec<&'static str>>,
        fails_on: Option<&'static str>,
        vm_deletion_waits_for: Option<Notify>,
    }

    impl FakeOperations {
        fn failing_on(operation: &'static str) -> Self {
            Self {
                fails_on: Some(operation),
                ..Self::default()
            }
        }

        fn does(&self, operation: &'static str) -> Result<(), String> {
            self.journal.lock().unwrap().push(operation);
            if self.fails_on == Some(operation) {
                return Err(format!("could not {operation}"));
            }
            Ok(())
        }

        fn journal(&self) -> Vec<&'static str> {
            self.journal.lock().unwrap().clone()
        }
    }

    impl RemovalOperations for FakeOperations {
        async fn disconnect_terminal(&self) -> Result<(), String> {
            self.does(TERMINAL)
        }

        async fn delete_vm(&self) -> Result<(), String> {
            self.does(VM)?;
            if let Some(end) = &self.vm_deletion_waits_for {
                end.notified().await;
            }
            Ok(())
        }

        async fn forget_the_engine(&self) -> Result<(), String> {
            self.does(FORGET)
        }

        async fn delete_programs(&self) -> Result<EngineRemoval, String> {
            self.does(PROGRAMS)?;
            Ok(EngineRemoval {
                programs_kept_for_colima: false,
            })
        }
    }

    #[tokio::test]
    async fn a_running_engine_is_deleted_down_to_the_settings_of_nookat() {
        let home = tempfile::tempdir().unwrap();
        let engine = NookatEngine::in_home(home.path());
        let pid_file = engine.colima_home().join("_lima/colima-nookat/ha.pid");
        let program = engine.programs_prefix().join("bin/limactl");
        let config = home.path().join(".nookat/config.json");
        for file in [&pid_file, &program, &config] {
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, "content").unwrap();
        }
        let mut vm = Command::new("/bin/sh")
            .args(["-c", "while :; do sleep 0.1; done"])
            .arg(&pid_file)
            .spawn()
            .unwrap();
        fs::write(&pid_file, vm.id().to_string()).unwrap();

        let vm_deleted = delete_vm(&engine).await;
        let programs_deleted = delete_programs(&engine, false).await;
        let _ = vm.kill();
        let ended_by = vm.wait().unwrap().signal();

        assert_eq!((vm_deleted, programs_deleted), (Ok(()), Ok(())));
        assert_eq!(ended_by, Some(Signal::TERM.as_raw()));
        assert!(!engine.colima_home().exists());
        assert!(!engine.programs_prefix().exists());
        assert!(config.exists());
    }

    fn failed_setup() -> CurrentEngineSetup {
        let setup = CurrentEngineSetup::default();
        setup
            .begin(&EngineSetup::starting_at(EngineSetupStep::StartVm))
            .expect("no other setup");
        setup.fail_if_running("no internet").expect("a setup");
        setup
    }

    #[tokio::test]
    async fn the_terminal_goes_first_because_it_needs_the_programs_and_they_go_last() {
        let operations = FakeOperations::default();

        remove(&operations, &CurrentEngineSetup::default())
            .await
            .expect("the engine is removed");

        assert_eq!(operations.journal(), [TERMINAL, VM, FORGET, PROGRAMS]);
    }

    #[tokio::test]
    async fn nothing_after_a_failed_step_is_touched() {
        let steps = [TERMINAL, VM, FORGET, PROGRAMS];
        for (index, step) in steps.into_iter().enumerate() {
            let operations = FakeOperations::failing_on(step);

            let error = remove(&operations, &CurrentEngineSetup::default())
                .await
                .expect_err("must fail");

            assert_eq!(error, format!("could not {step}"));
            assert_eq!(operations.journal(), steps[..=index]);
        }
    }

    #[tokio::test]
    async fn a_failed_setup_is_forgotten_only_with_the_engine() {
        let setup = failed_setup();
        remove(&FakeOperations::failing_on(VM), &setup)
            .await
            .expect_err("must fail");
        assert!(setup.current().is_some());

        remove(&FakeOperations::default(), &setup)
            .await
            .expect("the engine is removed");
        assert_eq!(setup.current(), None);
    }

    #[tokio::test]
    async fn a_reset_deletes_only_the_vm() {
        let operations = FakeOperations::default();

        delete_vm_for_a_new_setup(&operations, &CurrentEngineSetup::default())
            .await
            .expect("the VM is deleted");

        assert_eq!(operations.journal(), [VM]);
    }

    #[tokio::test]
    async fn a_running_setup_is_not_disturbed() {
        let setup = CurrentEngineSetup::default();
        setup
            .begin(&EngineSetup::starting_at(EngineSetupStep::StartVm))
            .expect("no other setup");
        let operations = FakeOperations::default();

        let removal = remove(&operations, &setup).await;
        let reset = delete_vm_for_a_new_setup(&operations, &setup).await;

        assert!(removal.is_err_and(|e| e.contains("being set up")));
        assert!(reset.is_err_and(|e| e.contains("being set up")));
        assert!(operations.journal().is_empty());
    }

    #[tokio::test]
    async fn an_engine_that_starts_is_not_deleted() {
        let setup = CurrentEngineSetup::default();
        let operations = FakeOperations::default();
        let start = setup
            .begin_vm_start(|| Ok(EngineChoice::NookatEngine))
            .expect("a start");

        let error = remove(&operations, &setup).await.expect_err("must fail");
        assert!(error.contains("starting"), "{error}");
        assert!(operations.journal().is_empty());

        drop(start);
        remove(&operations, &setup)
            .await
            .expect("the engine is removed");
    }

    #[tokio::test]
    async fn the_engine_cannot_start_while_it_is_deleted_but_another_can() {
        let setup = CurrentEngineSetup::default();
        let operations = FakeOperations {
            vm_deletion_waits_for: Some(Notify::new()),
            ..FakeOperations::default()
        };
        let removal = remove(&operations, &setup);
        tokio::pin!(removal);
        let still_deletes = tokio::time::timeout(Duration::from_millis(20), &mut removal).await;
        assert!(still_deletes.is_err());

        let nookat_engine = setup.begin_vm_start(|| Ok(EngineChoice::NookatEngine));
        let other_engine = setup.begin_vm_start(|| Ok(EngineChoice::DetectedEngine));
        assert!(nookat_engine.is_err_and(|e| e.contains("being deleted")));
        assert!(other_engine.is_ok());

        if let Some(end) = &operations.vm_deletion_waits_for {
            end.notify_one();
        }
        removal.await.expect("the engine is removed");
        assert!(setup
            .begin_vm_start(|| Ok(EngineChoice::NookatEngine))
            .is_ok());
    }
}
