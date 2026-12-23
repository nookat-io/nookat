use std::str::Chars;

const DISK_FULL: &str =
    "There is not enough free disk space on this Mac. Free up some space and try again.";
const DOWNLOAD_FAILED: &str = "The virtual machine image could not be downloaded. Check the internet connection and try again.";
const DOWNLOAD_SERVER_FAILED: &str =
    "The download server has a problem right now. Try again later.";
const DOWNLOAD_DAMAGED: &str =
    "The downloaded virtual machine image is damaged. Try again to download it once more.";
const MACOS_TOO_OLD: &str = "The virtual machine needs macOS 13 or newer.";
const STILL_STARTING_OR_STOPPING: &str =
    "The virtual machine is still starting or stopping. Wait a few seconds and try again.";
const UNKNOWN_REASON: &str = "The virtual machine did not start. The details are in the logs.";

const REASONS_BY_PHRASES_PRINTED_TOGETHER: [(&[&str], &str); 10] = [
    (&["no space left on device"], DISK_FULL),
    (&["DNS lookup failed for host"], DOWNLOAD_FAILED),
    (
        &["connection refused. The server may be down"],
        DOWNLOAD_FAILED,
    ),
    (
        &["connection timed out. Check your network"],
        DOWNLOAD_FAILED,
    ),
    (
        &["request timed out. The server may be slow"],
        DOWNLOAD_FAILED,
    ),
    (
        &["server error (", "Try again later"],
        DOWNLOAD_SERVER_FAILED,
    ),
    (&["checksum mismatch for"], DOWNLOAD_DAMAGED),
    (&["VZ driver requires macOS 13"], MACOS_TOO_OLD),
    (&["invalid vmType: 'vz'"], MACOS_TOO_OLD),
    (
        &["another hostagent may already be running"],
        STILL_STARTING_OR_STOPPING,
    ),
];

const INFO_LEVEL: &str = "info";
const FAILURE_LEVELS: [&str; 2] = ["fatal", "error"];
const LOG_SYNTAX: [&str; 3] = ["time=\"", "level=", "msg="];

pub struct LogEntry {
    pub is_info: bool,
    is_failure: bool,
    pub message: String,
}

pub fn start_failure_message(output: &[String], command_error: String) -> String {
    if output.is_empty() {
        return command_error;
    }

    known_reason(&output.join("\n"))
        .map(str::to_string)
        .or_else(|| {
            last_meaningful_failure(output)
                .map(|message| format!("The virtual machine did not start: {message}"))
        })
        .unwrap_or_else(|| UNKNOWN_REASON.to_string())
}

fn known_reason(output: &str) -> Option<&'static str> {
    REASONS_BY_PHRASES_PRINTED_TOGETHER
        .iter()
        .find(|(phrases, _)| phrases.iter().all(|phrase| output.contains(phrase)))
        .map(|(_, reason)| *reason)
}

fn last_meaningful_failure(output: &[String]) -> Option<String> {
    output
        .iter()
        .rev()
        .filter_map(|line| innermost_log_entry(line))
        .filter(|entry| entry.is_failure)
        .map(|entry| entry.message.trim().to_string())
        .find(|message| explains_the_failure(message))
}

fn explains_the_failure(message: &str) -> bool {
    !message.is_empty()
        && !ends_in_exit_status(message)
        && !LOG_SYNTAX.iter().any(|syntax| message.contains(syntax))
}

fn ends_in_exit_status(message: &str) -> bool {
    message
        .rsplit_once("exit status ")
        .is_some_and(|(_, status)| status.parse::<u32>().is_ok())
}

fn innermost_log_entry(text: &str) -> Option<LogEntry> {
    let entry = parse_log_entry(text)?;

    match innermost_log_entry(&entry.message) {
        Some(inner) => Some(LogEntry {
            is_info: entry.is_info && inner.is_info,
            is_failure: entry.is_failure || inner.is_failure,
            message: inner.message,
        }),
        None => Some(entry),
    }
}

pub fn parse_log_entry(text: &str) -> Option<LogEntry> {
    let (_, from_level) = text.split_once("level=")?;
    let (level, from_message) = from_level.split_once(" msg=")?;
    if level.contains(char::is_whitespace) {
        return None;
    }

    let message = match from_message.strip_prefix('"') {
        Some(quoted) => unescape_until_closing_quote(quoted)?,
        None => from_message.split_whitespace().next()?.to_string(),
    };

    Some(LogEntry {
        is_info: level == INFO_LEVEL,
        is_failure: FAILURE_LEVELS.contains(&level),
        message,
    })
}

fn unescape_until_closing_quote(quoted: &str) -> Option<String> {
    let mut characters = quoted.chars();
    let mut text = String::new();

    loop {
        match characters.next()? {
            '"' => return Some(text),
            '\\' => text.push(unescape(&mut characters)?),
            character => text.push(character),
        }
    }
}

fn unescape(after_backslash: &mut Chars) -> Option<char> {
    match after_backslash.next()? {
        'n' => Some('\n'),
        'r' => Some('\r'),
        't' => Some('\t'),
        'x' => character_from_hex(after_backslash, 2),
        'u' => character_from_hex(after_backslash, 4),
        'U' => character_from_hex(after_backslash, 8),
        character => Some(character),
    }
}

fn character_from_hex(characters: &mut Chars, digits: usize) -> Option<char> {
    let code: String = characters.take(digits).collect();
    char::from_u32(u32::from_str_radix(&code, 16).ok()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const COMMAND_ERROR: &str = "The command exited with code 1";

    const STDERR_OF_A_RESTART_THAT_CAME_TOO_EARLY: &str = r#"time="2026-12-22T11:54:44+01:00" level=info msg="starting colima [profile=nookat-e2e-restart]"
time="2026-12-22T11:54:44+01:00" level=info msg="runtime: docker"
time="2026-12-22T11:54:44+01:00" level=info msg="starting ..." context=vm
time="2026-12-22T11:54:44+01:00" level=fatal msg="error starting vm: error at 'starting': exit status 1""#;
    const STDOUT_OF_A_RESTART_THAT_CAME_TOO_EARLY: &str = r#"time="2026-12-22T11:54:44+01:00" level=info msg="[hostagent] time=\"2026-12-22T11:54:44+01:00\" level=fatal msg=\"another hostagent may already be running with pid 42957 (pidfile `/Users/me/.colima/_lima/colima-nookat-e2e-restart/ha.pid`)\"""#;

    fn message_for(output: &str) -> String {
        let lines: Vec<String> = output.lines().map(str::to_string).collect();
        let message = start_failure_message(&lines, COMMAND_ERROR.to_string());

        for log_syntax in ["time=\"", "level=", "msg="] {
            assert!(!message.contains(log_syntax), "{message}");
        }
        message
    }

    fn log_line(level: &str, message: &str) -> String {
        format!("time=\"2026-12-22T11:54:44+01:00\" level={level} msg={message:?}")
    }

    fn printed_by_the_host_agent(line: &str) -> String {
        log_line("info", &format!("[hostagent] {line}"))
    }

    fn assert_every_stream_gives(reason: &str, expected: &str) {
        let on_stderr = log_line("fatal", &format!("error starting vm: {reason}"));
        let on_stdout = format!(
            "{}\n{}",
            printed_by_the_host_agent(&log_line("fatal", reason)),
            STDERR_OF_A_RESTART_THAT_CAME_TOO_EARLY
        );

        assert_eq!(message_for(&on_stderr), expected, "{reason}");
        assert_eq!(message_for(&on_stdout), expected, "{reason}");
    }

    #[test]
    fn a_restart_that_came_too_early_says_to_wait() {
        let output = format!(
            "{STDOUT_OF_A_RESTART_THAT_CAME_TOO_EARLY}\n{STDERR_OF_A_RESTART_THAT_CAME_TOO_EARLY}"
        );

        assert_eq!(
            message_for(&output),
            "The virtual machine is still starting or stopping. Wait a few seconds and try again."
        );
    }

    #[test]
    fn a_full_disk_says_to_free_up_space() {
        assert_every_stream_gives(
            "write /Users/me/.colima/_lima/_disks/colima/datadisk: no space left on device",
            DISK_FULL,
        );
    }

    #[test]
    fn a_download_without_a_connection_says_to_check_it() {
        for reason in [
            "DNS lookup failed for host 'github.com'",
            "connection refused. The server may be down",
            "connection timed out. Check your network",
            "request timed out. The server may be slow",
        ] {
            assert_every_stream_gives(reason, DOWNLOAD_FAILED);
        }
    }

    #[test]
    fn a_failing_download_server_says_to_try_later() {
        assert_every_stream_gives(
            "server error (HTTP 503). Try again later",
            DOWNLOAD_SERVER_FAILED,
        );
    }

    #[test]
    fn a_server_error_without_the_advice_to_try_later_is_not_a_download_failure() {
        assert_eq!(
            message_for(&log_line("fatal", "server error (HTTP 503)")),
            "The virtual machine did not start: server error (HTTP 503)"
        );
    }

    #[test]
    fn a_damaged_download_says_to_download_it_again() {
        assert_every_stream_gives(
            "checksum mismatch for 'ubuntu-24.04-minimal-cloudimg-arm64-docker.qcow2'",
            DOWNLOAD_DAMAGED,
        );
    }

    #[test]
    fn a_mac_without_vz_says_which_macos_it_needs() {
        for reason in [
            "VZ driver requires macOS 13 or higher to run",
            "invalid vmType: 'vz'",
        ] {
            assert_every_stream_gives(reason, MACOS_TOO_OLD);
        }
    }

    #[test]
    fn a_running_host_agent_says_to_wait() {
        assert_every_stream_gives(
            "another hostagent may already be running with pid 42957",
            STILL_STARTING_OR_STOPPING,
        );
    }

    #[test]
    fn an_unknown_failure_shows_the_last_fatal_or_error_message_that_says_something() {
        let output = [
            log_line("error", "the first problem"),
            log_line("error", "the last problem"),
            log_line("warning", "something minor"),
            log_line("fatal", "error starting vm: exit status 1"),
            log_line("info", "cleaning up"),
        ]
        .join("\n");

        assert_eq!(
            message_for(&output),
            "The virtual machine did not start: the last problem"
        );
    }

    #[test]
    fn an_unknown_failure_shows_its_message_unescaped_and_without_the_fields_after_it() {
        let output = r#"time="2026-12-22T11:54:44+01:00" level=fatal msg="cannot read \"C:\\vm\" caf\u00e9\x21" context=vm"#;

        assert_eq!(
            message_for(output),
            r#"The virtual machine did not start: cannot read "C:\vm" café!"#
        );
    }

    #[test]
    fn an_unknown_failure_shows_a_message_logged_without_quotes() {
        assert_eq!(
            message_for(r#"time="2026-12-22T11:54:44+01:00" level=fatal msg=EOF context=vm"#),
            "The virtual machine did not start: EOF"
        );
    }

    #[test]
    fn an_unknown_failure_shows_the_message_of_the_line_carried_inside_another() {
        let from_the_host_agent = log_line("fatal", r#"cannot open "vz.sock""#);
        let output = [
            printed_by_the_host_agent(&from_the_host_agent),
            log_line("fatal", "error starting vm: exit status 1"),
        ]
        .join("\n");

        assert_eq!(
            message_for(&output),
            r#"The virtual machine did not start: cannot open "vz.sock""#
        );
    }

    #[test]
    fn a_line_cut_off_in_the_middle_is_not_shown() {
        let cut_off = printed_by_the_host_agent(r#"time="2026" level=fatal msg="cannot op"#);

        assert_eq!(message_for(&cut_off), UNKNOWN_REASON);
        assert_eq!(
            message_for(r#"time="2026" level=fatal msg="cannot op"#),
            UNKNOWN_REASON
        );
    }

    #[test]
    fn output_with_nothing_but_an_exit_status_gives_the_general_message() {
        assert_eq!(
            message_for(STDERR_OF_A_RESTART_THAT_CAME_TOO_EARLY),
            UNKNOWN_REASON
        );
        assert_eq!(
            message_for(&log_line("fatal", "exit status 1")),
            UNKNOWN_REASON
        );
        assert_eq!(message_for("exit status 1"), UNKNOWN_REASON);
    }

    #[test]
    fn a_command_that_printed_nothing_keeps_its_own_error() {
        assert_eq!(message_for(""), COMMAND_ERROR);
    }
}
