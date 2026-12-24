use crate::entities::InstallationProgress;

pub const KEPT_LOG_LINES: usize = 200;

pub struct CommandProgress {
    progress: InstallationProgress,
}

impl CommandProgress {
    pub fn new(step: &str, message: &str, log: &str) -> Self {
        let mut command_progress = CommandProgress {
            progress: InstallationProgress {
                step: String::new(),
                message: String::new(),
                percentage: None,
                logs: Vec::new(),
            },
        };
        command_progress.begin(step, message, log);
        command_progress
    }

    pub fn current(&self) -> &InstallationProgress {
        &self.progress
    }

    pub fn begin(&mut self, step: &str, message: &str, log: &str) {
        self.progress.step = step.to_string();
        self.progress.message = message.to_string();
        self.progress.percentage = None;
        self.log(format!("[INFO] {log}"));
    }

    pub fn begin_command(&mut self, step: &str, message: &str, command: &str) {
        self.begin(step, message, &format!("Running: {command}"));
    }

    pub fn output_line(&mut self, line: &str) {
        self.log(line.to_string());
    }

    pub fn succeed(&mut self, step: &str, message: &str) {
        self.progress.step = step.to_string();
        self.progress.message = message.to_string();
        self.progress.percentage = Some(100);
        self.log(format!("[INFO] {message}"));
    }

    pub fn fail(&mut self, step: &str, message: &str, error: &str) {
        self.progress.step = step.to_string();
        self.progress.message = message.to_string();
        self.progress.percentage = Some(100);
        self.log(format!("[ERROR] {error}"));
    }

    fn log(&mut self, line: String) {
        let logs = &mut self.progress.logs;
        logs.push(line);
        let overflow = logs.len().saturating_sub(KEPT_LOG_LINES);
        logs.drain(..overflow);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const STARTING_COLIMA: &str = r#"time="..." level=info msg="starting colima""#;
    const CREATING_THE_VM: &str = r#"time="..." level=info msg="creating and starting ...""#;

    const STARTING_THE_VM: &str = "Starting the virtual machine. This can take a few minutes.";

    fn starting_colima() -> CommandProgress {
        let mut progress = CommandProgress::new(
            "Checking the virtual machine...",
            "Verifying current VM status",
            "Checking the virtual machine",
        );
        progress.begin_command("Starting VM...", STARTING_THE_VM, "colima start default");
        progress
    }

    #[test]
    fn keeps_its_message_while_the_command_prints_and_logs_every_line_unchanged() {
        let mut progress = starting_colima();

        for line in [STARTING_COLIMA, CREATING_THE_VM] {
            progress.output_line(line);
            assert_eq!(progress.current().message, STARTING_THE_VM);
        }

        assert_eq!(
            progress.current().logs,
            [
                "[INFO] Checking the virtual machine",
                "[INFO] Running: colima start default",
                STARTING_COLIMA,
                CREATING_THE_VM
            ]
        );
    }

    #[test]
    fn names_the_step_shows_its_message_and_logs_the_command_it_runs() {
        let progress = starting_colima();

        let current = progress.current();
        assert_eq!(current.step, "Starting VM...");
        assert_eq!(current.message, STARTING_THE_VM);
        assert_eq!(
            current.logs.last().unwrap(),
            "[INFO] Running: colima start default"
        );
    }

    #[test]
    fn reports_no_percentage_while_a_command_runs_and_100_once_it_ends() {
        let mut succeeding = starting_colima();
        succeeding.output_line(STARTING_COLIMA);
        assert_eq!(succeeding.current().percentage, None);

        succeeding.succeed(
            "VM startup complete",
            "The virtual machine started successfully",
        );
        assert_eq!(succeeding.current().percentage, Some(100));
        assert_eq!(
            succeeding.current().logs.last().unwrap(),
            "[INFO] The virtual machine started successfully"
        );

        let mut failing = starting_colima();
        failing.output_line(STARTING_COLIMA);
        assert_eq!(failing.current().percentage, None);

        failing.fail(
            "VM startup failed",
            "The virtual machine did not start",
            "The virtual machine did not start: exit status 1",
        );
        assert_eq!(failing.current().percentage, Some(100));
        assert_eq!(
            failing.current().logs.last().unwrap(),
            "[ERROR] The virtual machine did not start: exit status 1"
        );
    }

    #[test]
    fn starts_each_step_without_a_percentage() {
        let mut progress = starting_colima();
        progress.succeed(
            "VM startup complete",
            "The virtual machine started successfully",
        );

        progress.begin_command("Starting VM...", STARTING_THE_VM, "colima start work");

        assert_eq!(progress.current().percentage, None);
    }

    #[test]
    fn keeps_only_the_newest_lines() {
        let mut progress = CommandProgress::new("Starting VM...", "colima start", "line 1");

        for number in 2..=KEPT_LOG_LINES + 10 {
            progress.output_line(&format!("line {number}"));
        }

        let logs = &progress.current().logs;
        assert_eq!(logs.len(), KEPT_LOG_LINES);
        assert_eq!(logs[0], "line 11");
        assert_eq!(
            logs.last().unwrap(),
            &format!("line {}", KEPT_LOG_LINES + 10)
        );
    }
}
