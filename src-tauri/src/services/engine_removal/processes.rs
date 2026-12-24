use crate::services::colima::NookatEngine;
use rustix::process::{kill_process, Pid, Signal};
use std::fs;
use std::path::Path;
use std::time::Duration;
use tokio::process::Command;
use tracing::{debug, instrument, warn};

const PS: &str = "/bin/ps";
const PID_FILE_EXTENSION: &str = "pid";
const POLL_INTERVAL: Duration = Duration::from_millis(200);

struct Patience {
    after_a_request: Duration,
    after_a_kill: Duration,
}

const PATIENCE: Patience = Patience {
    after_a_request: Duration::from_secs(15),
    after_a_kill: Duration::from_secs(5),
};

#[instrument(skip_all, err)]
pub async fn end_programs_of(engine: &NookatEngine) -> Result<(), String> {
    end_programs(engine, &PATIENCE).await
}

async fn end_programs(engine: &NookatEngine, patience: &Patience) -> Result<(), String> {
    let pids = pids_noted_in(&engine.colima_home());
    for (signal, patience) in [
        (Signal::TERM, patience.after_a_request),
        (Signal::KILL, patience.after_a_kill),
    ] {
        let running = running_programs(engine, &pids).await?;
        for pid in &running {
            debug!("Sending {:?} to the engine program {:?}", signal, pid);
            if let Err(e) = kill_process(*pid, signal) {
                warn!("Failed to send {:?} to {:?}: {}", signal, pid, e);
            }
        }
        if ended_within(engine, &running, patience).await? {
            return Ok(());
        }
    }

    Err("The virtual machine of Nookat Engine did not stop, so nothing was deleted".to_string())
}

async fn ended_within(
    engine: &NookatEngine,
    pids: &[Pid],
    patience: Duration,
) -> Result<bool, String> {
    let end = tokio::time::Instant::now() + patience;
    loop {
        if running_programs(engine, pids).await?.is_empty() {
            return Ok(true);
        }
        if tokio::time::Instant::now() >= end {
            return Ok(false);
        }
        tokio::time::sleep(POLL_INTERVAL).await;
    }
}

fn pids_noted_in(folder: &Path) -> Vec<Pid> {
    let mut pids = Vec::new();
    let mut folders = vec![folder.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            let path = entry.path();
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                folders.push(path);
            } else if path
                .extension()
                .is_some_and(|extension| extension == PID_FILE_EXTENSION)
            {
                pids.extend(pid_in(&path));
            }
        }
    }
    pids.sort_unstable_by_key(|pid| pid.as_raw_nonzero());
    pids.dedup();
    pids
}

fn pid_in(file: &Path) -> Option<Pid> {
    let pid = fs::read_to_string(file).ok()?.trim().parse().ok()?;
    (pid > 1).then(|| Pid::from_raw(pid)).flatten()
}

async fn running_programs(engine: &NookatEngine, pids: &[Pid]) -> Result<Vec<Pid>, String> {
    if pids.is_empty() {
        return Ok(Vec::new());
    }

    let list = pids
        .iter()
        .map(|pid| pid.as_raw_nonzero().to_string())
        .collect::<Vec<_>>()
        .join(",");
    let output = Command::new(PS)
        .args(["-ww", "-o", "pid=,command=", "-p", &list])
        .output()
        .await
        .map_err(|e| format!("Failed to check which programs of Nookat Engine run: {}", e))?;

    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| line.trim_start().split_once(' '))
        .filter(|(_, command)| engine.runs_as(command))
        .filter_map(|(pid, _)| Pid::from_raw(pid.parse().ok()?))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use tempfile::TempDir;

    const IMPATIENCE: Patience = Patience {
        after_a_request: Duration::from_secs(1),
        after_a_kill: Duration::from_secs(5),
    };
    const ENDS_WHEN_ASKED: &str = "while :; do sleep 0.1; done";
    const IGNORES_REQUESTS: &str = "trap '' TERM; while :; do sleep 0.1; done";

    struct Engine {
        home: TempDir,
        started: Vec<Pid>,
    }

    impl Engine {
        fn new() -> Self {
            Self {
                home: tempfile::tempdir().unwrap(),
                started: Vec::new(),
            }
        }

        fn nookat(&self) -> NookatEngine {
            NookatEngine::in_home(self.home.path())
        }

        fn pid_file(&self, name: &str) -> PathBuf {
            let file = self.nookat().colima_home().join(name);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            file
        }

        fn start(&mut self, script: &str, arguments: &str) -> Pid {
            let output = std::process::Command::new("/bin/sh")
                .args([
                    "-c",
                    &format!("/bin/sh -c \"$0\" {arguments} >/dev/null 2>&1 & echo $!"),
                    script,
                ])
                .output()
                .unwrap();
            let pid = String::from_utf8(output.stdout).unwrap();
            let pid = Pid::from_raw(pid.trim().parse().unwrap()).unwrap();
            self.started.push(pid);
            pid
        }

        fn start_noted(&mut self, script: &str, pid_file: &str) -> Pid {
            let file = self.pid_file(pid_file);
            let pid = self.start(script, &format!("limactl --pidfile '{}'", file.display()));
            note(pid, &file);
            pid
        }
    }

    impl Drop for Engine {
        fn drop(&mut self) {
            for pid in &self.started {
                let _ = kill_process(*pid, Signal::KILL);
            }
        }
    }

    fn note(pid: Pid, file: &Path) {
        fs::write(file, format!("{}\n", pid.as_raw_nonzero())).unwrap();
    }

    fn runs(pid: Pid) -> bool {
        let output = std::process::Command::new(PS)
            .args(["-o", "command=", "-p", &pid.as_raw_nonzero().to_string()])
            .output()
            .unwrap();
        String::from_utf8(output.stdout).unwrap().contains("sleep")
    }

    #[tokio::test]
    async fn ends_every_program_that_noted_its_pid_in_any_subfolder() {
        let mut engine = Engine::new();
        let vm = engine.start_noted(ENDS_WHEN_ASKED, "_lima/colima-nookat/ha.pid");
        let network = engine.start_noted(ENDS_WHEN_ASKED, "_lima/_networks/user-v2/net.pid");
        note(vm, &engine.pid_file("_lima/colima-nookat/vz.pid"));

        end_programs(&engine.nookat(), &PATIENCE).await.unwrap();

        assert!(!runs(vm));
        assert!(!runs(network));
    }

    #[tokio::test]
    async fn ends_the_file_watcher_of_colima_that_does_not_name_the_folder() {
        let mut engine = Engine::new();
        let watcher = engine.start(ENDS_WHEN_ASKED, "/elsewhere/bin/colima daemon start nookat");
        let watcher_of_the_user = engine.start(
            ENDS_WHEN_ASKED,
            "/elsewhere/bin/colima daemon start default",
        );
        note(watcher, &engine.pid_file("nookat/daemon/daemon.pid"));
        note(watcher_of_the_user, &engine.pid_file("nookat/stale.pid"));

        end_programs(&engine.nookat(), &PATIENCE).await.unwrap();

        assert!(!runs(watcher));
        assert!(runs(watcher_of_the_user));
    }

    #[tokio::test]
    async fn kills_a_program_that_does_not_end_when_asked() {
        let mut engine = Engine::new();
        let frozen = engine.start_noted(IGNORES_REQUESTS, "_lima/colima-nookat/ha.pid");

        end_programs(&engine.nookat(), &IMPATIENCE).await.unwrap();

        assert!(!runs(frozen));
    }

    #[tokio::test]
    async fn leaves_a_program_alone_that_got_the_pid_of_an_ended_one() {
        let mut engine = Engine::new();
        let unrelated = engine.start(ENDS_WHEN_ASKED, "unrelated");
        note(unrelated, &engine.pid_file("_lima/colima-nookat/ha.pid"));

        end_programs(&engine.nookat(), &PATIENCE).await.unwrap();

        assert!(runs(unrelated));
    }

    #[tokio::test]
    async fn has_nothing_to_end_without_a_folder_or_with_unreadable_pid_files() {
        let engine = Engine::new();
        end_programs(&engine.nookat(), &PATIENCE).await.unwrap();

        for (name, content) in [
            ("a.pid", ""),
            ("b.pid", "-1"),
            ("c.pid", "1"),
            ("d.pid", "x"),
        ] {
            fs::write(engine.pid_file(name), content).unwrap();
        }

        assert_eq!(pids_noted_in(&engine.nookat().colima_home()), []);
        end_programs(&engine.nookat(), &PATIENCE).await.unwrap();
    }
}
