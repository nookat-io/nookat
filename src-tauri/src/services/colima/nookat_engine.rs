use crate::services::binary_install::bin_dir;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

const FOLDER_IN_HOME: &str = ".nookat";
const PROFILE: &str = "nookat";
const LIMA_HOME_IN_COLIMA_HOME: &str = "_lima";
const LIMA_INSTANCE: &str = "colima-nookat";
const FILE_WATCHER: &str = "/colima daemon start nookat";
const LONGEST_LIMA_SOCKET: &str = "ssh.sock.1234567890123456";
const MACOS_SOCKET_PATH_LIMIT: usize = 104;

const SYSTEM_PROGRAMS: [&str; 4] = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
const HOMEBREW_PROGRAMS_FOR_QEMU: [&str; 2] = ["/opt/homebrew/bin", "/usr/local/bin"];

const VARIABLES_PASSED_ON: [&str; 12] = [
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "http_proxy",
    "HTTP_PROXY",
    "https_proxy",
    "HTTPS_PROXY",
    "all_proxy",
    "ALL_PROXY",
    "no_proxy",
    "NO_PROXY",
];

#[derive(Debug, Clone, PartialEq)]
pub struct NookatEngine {
    folder: PathBuf,
}

#[derive(Debug, PartialEq)]
pub struct EngineLaunch {
    pub program: PathBuf,
    pub environment: Vec<(&'static str, OsString)>,
}

impl NookatEngine {
    pub fn in_home(home: &Path) -> Self {
        Self::in_folder(home.join(FOLDER_IN_HOME))
    }

    fn in_folder(folder: PathBuf) -> Self {
        Self { folder }
    }

    pub fn profile(&self) -> &'static str {
        PROFILE
    }

    pub fn programs_prefix(&self) -> PathBuf {
        self.folder.join("engine")
    }

    pub fn programs(&self) -> PathBuf {
        bin_dir(&self.programs_prefix())
    }

    pub fn terminal_programs(&self) -> PathBuf {
        bin_dir(&self.folder)
    }

    pub fn colima(&self) -> PathBuf {
        self.programs().join("colima")
    }

    pub fn colima_home(&self) -> PathBuf {
        self.folder.join("vm")
    }

    pub fn docker_config(&self) -> PathBuf {
        self.folder.join("docker")
    }

    pub fn runs_as(&self, command: &str) -> bool {
        let names_the_folder = [self.colima_home(), self.colima_home_as_lima_resolves_it()]
            .iter()
            .any(|folder| command.contains(&format!("{}/", folder.display())));
        names_the_folder || command.contains(FILE_WATCHER)
    }

    pub fn colima_launch(
        &self,
        inherited: impl Fn(&str) -> Option<OsString>,
    ) -> Result<EngineLaunch, String> {
        self.create_colima_home()?;

        let passed_on = VARIABLES_PASSED_ON
            .into_iter()
            .filter_map(|name| Some((name, inherited(name)?)));
        let environment = [
            ("PATH", self.search_path()?),
            ("COLIMA_HOME", self.colima_home().into_os_string()),
            ("DOCKER_CONFIG", self.docker_config().into_os_string()),
        ]
        .into_iter()
        .chain(passed_on)
        .collect();

        Ok(EngineLaunch {
            program: self.colima(),
            environment,
        })
    }

    fn create_colima_home(&self) -> Result<(), String> {
        let colima_home = self.colima_home();
        std::fs::create_dir_all(&colima_home)
            .map_err(|e| format!("Failed to create {}: {}", colima_home.display(), e))
    }

    fn search_path(&self) -> Result<OsString, String> {
        let elsewhere = SYSTEM_PROGRAMS
            .into_iter()
            .chain(HOMEBREW_PROGRAMS_FOR_QEMU)
            .map(PathBuf::from);
        std::env::join_paths(std::iter::once(self.programs()).chain(elsewhere)).map_err(|e| {
            format!(
                "Nookat Engine cannot run from {}: {}",
                self.folder.display(),
                e
            )
        })
    }

    pub fn check_socket_paths_fit(&self) -> Result<(), String> {
        let colima_home = self.colima_home_as_lima_resolves_it();
        let longest_socket = colima_home
            .join(LIMA_HOME_IN_COLIMA_HOME)
            .join(LIMA_INSTANCE)
            .join(LONGEST_LIMA_SOCKET);
        let socket_length = longest_socket.as_os_str().len();
        if socket_length < MACOS_SOCKET_PATH_LIMIT {
            return Ok(());
        }

        let home_length = colima_home.as_os_str().len();
        let length_inside_the_home = socket_length - home_length;
        Err(format!(
            "Nookat Engine cannot keep its virtual machine in {}: macOS limits the length of socket paths, so this folder path can have at most {} characters, and it has {}",
            colima_home.display(),
            MACOS_SOCKET_PATH_LIMIT - 1 - length_inside_the_home,
            home_length
        ))
    }

    fn colima_home_as_lima_resolves_it(&self) -> PathBuf {
        resolve_links_of_existing_folders(&self.colima_home())
    }
}

fn resolve_links_of_existing_folders(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => resolve_links_of_existing_folders(parent).join(name),
        _ => path.to_path_buf(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::os::unix::fs::symlink;
    use std::process::Command;

    fn nothing_inherited(_name: &str) -> Option<OsString> {
        None
    }

    fn output_in(launch: EngineLaunch, program: &str, args: &[&str]) -> String {
        let output = Command::new(program)
            .env_clear()
            .envs(launch.environment)
            .args(args)
            .output()
            .unwrap();
        assert!(output.status.success(), "{:?}", output);
        String::from_utf8(output.stdout).unwrap()
    }

    #[test]
    fn everything_the_engine_keeps_sits_in_the_nookat_folder() {
        let engine = NookatEngine::in_home(Path::new("/Users/me"));

        assert_eq!(engine.profile(), "nookat");
        assert_eq!(
            engine.colima(),
            PathBuf::from("/Users/me/.nookat/engine/bin/colima")
        );
        assert_eq!(engine.colima_home(), PathBuf::from("/Users/me/.nookat/vm"));
        assert_eq!(
            engine.docker_config(),
            PathBuf::from("/Users/me/.nookat/docker")
        );
    }

    #[test]
    fn runs_its_own_colima_with_its_own_folders_and_nothing_else_from_the_user() {
        let home = tempfile::tempdir().unwrap();
        let engine = NookatEngine::in_home(home.path());
        let user_environment = HashMap::from([
            ("HOME", "/Users/me"),
            ("TMPDIR", "/var/folders/me"),
            ("HTTPS_PROXY", "http://proxy.example.com:3128"),
            ("PATH", "/Users/me/other-colima/bin"),
            ("COLIMA_HOME", "/Users/me/.colima"),
            ("COLIMA_PROFILE", "work"),
            ("COLIMA_BINARY", "/Users/me/other-colima/bin/colima"),
            ("LIMA_HOME", "/Users/me/.lima"),
            ("LIMA_SSH_PORT_FORWARDER", "false"),
            ("DOCKER_CONFIG", "/Users/me/.docker"),
            (
                "DOCKER_HOST",
                "unix:///Users/me/.colima/default/docker.sock",
            ),
            ("DOCKER_CONTEXT", "colima"),
        ]);

        let launch = engine
            .colima_launch(|name| user_environment.get(name).map(OsString::from))
            .unwrap();

        assert_eq!(launch.program, engine.colima());
        let folder = home.path().join(".nookat");
        let folder = folder.to_str().unwrap();
        let path = format!(
            "{folder}/engine/bin:/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin"
        );
        assert_eq!(
            HashMap::from_iter(launch.environment),
            HashMap::from([
                ("PATH", OsString::from(path)),
                ("COLIMA_HOME", OsString::from(format!("{folder}/vm"))),
                ("DOCKER_CONFIG", OsString::from(format!("{folder}/docker"))),
                ("HOME", OsString::from("/Users/me")),
                ("TMPDIR", OsString::from("/var/folders/me")),
                (
                    "HTTPS_PROXY",
                    OsString::from("http://proxy.example.com:3128")
                ),
            ])
        );
    }

    #[test]
    fn its_folder_exists_before_colima_runs_because_colima_ignores_a_home_that_is_missing() {
        let home = tempfile::tempdir().unwrap();
        let engine = NookatEngine::in_home(home.path());
        assert!(!engine.colima_home().exists());

        let launch = engine.colima_launch(nothing_inherited).unwrap();

        let folder_colima_uses = "[ -d \"$COLIMA_HOME\" ] && echo own || echo users";
        assert_eq!(
            output_in(launch, "/bin/sh", &["-c", folder_colima_uses]),
            "own\n"
        );
    }

    #[test]
    fn does_not_run_colima_when_its_folder_cannot_be_created() {
        let home = tempfile::tempdir().unwrap();
        let engine = NookatEngine::in_home(home.path());
        std::fs::create_dir(home.path().join(".nookat")).unwrap();
        std::fs::write(engine.colima_home(), "a file in the way").unwrap();

        let error = engine
            .colima_launch(nothing_inherited)
            .expect_err("must fail");

        assert!(
            error.contains(engine.colima_home().to_str().unwrap()),
            "{error}"
        );
    }

    #[test]
    fn finds_the_programs_installed_next_to_colima_before_any_other() {
        let home = tempfile::tempdir().unwrap();
        let engine = NookatEngine::in_home(home.path());
        std::fs::create_dir_all(engine.programs()).unwrap();
        symlink("/bin/echo", engine.programs().join("env")).unwrap();

        let launch = engine.colima_launch(nothing_inherited).unwrap();

        assert_eq!(
            output_in(launch, "/bin/sh", &["-c", "env from the engine"]),
            "from the engine\n"
        );
    }

    #[test]
    fn recognises_its_programs_and_not_those_of_another_colima() {
        let engine = NookatEngine::in_home(Path::new("/Users/me"));
        let bin = "/Users/me/.nookat/engine/bin";

        for command in [
            format!("{bin}/limactl hostagent --pidfile /Users/me/.nookat/vm/_lima/colima-nookat/ha.pid"),
            format!("{bin}/limactl usernet -p /Users/me/.nookat/vm/_lima/_networks/user-v2/usernet_user-v2.pid"),
            format!("{bin}/colima daemon start nookat --inotify --inotify-dir /Users/me/"),
        ] {
            assert!(engine.runs_as(&command), "{command}");
        }
        for command in [
            format!("{bin}/limactl hostagent --pidfile /Users/me/.colima/_lima/colima/ha.pid"),
            format!("{bin}/colima daemon start default --inotify --inotify-dir /Users/me/"),
            "/Applications/Nookat.app/Contents/MacOS/nookat".to_string(),
        ] {
            assert!(!engine.runs_as(&command), "{command}");
        }
    }

    #[test]
    fn recognises_its_programs_behind_a_link_because_lima_follows_links() {
        let dir = tempfile::tempdir().unwrap();
        let real_vm = dir.path().join("disk");
        std::fs::create_dir_all(&real_vm).unwrap();
        std::fs::create_dir_all(dir.path().join(".nookat")).unwrap();
        symlink(&real_vm, dir.path().join(".nookat/vm")).unwrap();
        let real_vm = std::fs::canonicalize(real_vm).unwrap();

        let command = format!(
            "limactl hostagent --pidfile {}/_lima/ha.pid",
            real_vm.display()
        );

        assert!(NookatEngine::in_home(dir.path()).runs_as(&command));
    }

    fn engine_whose_longest_socket_has(length: usize) -> NookatEngine {
        let socket_in_folder = "/vm/_lima/colima-nookat/ssh.sock.1234567890123456".len();
        engine_in_a_folder_of(length - socket_in_folder)
    }

    fn engine_in_a_folder_of(length: usize) -> NookatEngine {
        NookatEngine::in_folder(PathBuf::from(format!("/{}", "f".repeat(length - 1))))
    }

    #[test]
    fn an_ordinary_home_leaves_room_for_the_sockets() {
        assert_eq!(
            NookatEngine::in_home(Path::new("/Users/me")).check_socket_paths_fit(),
            Ok(())
        );
    }

    #[test]
    fn accepts_the_longest_socket_path_lima_accepts() {
        assert_eq!(
            engine_whose_longest_socket_has(103).check_socket_paths_fit(),
            Ok(())
        );
    }

    #[test]
    fn rejects_a_socket_path_lima_rejects_and_says_how_long_the_folder_path_can_be() {
        let longest_allowed = engine_whose_longest_socket_has(103)
            .colima_home()
            .as_os_str()
            .len();
        let error = engine_whose_longest_socket_has(104)
            .check_socket_paths_fit()
            .expect_err("must fail");

        assert!(error.contains("/ffff"), "{error}");
        assert!(
            error.contains(&format!("at most {longest_allowed} characters")),
            "{error}"
        );
        assert!(
            error.ends_with(&format!("it has {}", longest_allowed + 1)),
            "{error}"
        );
    }

    #[test]
    fn measures_the_folder_a_link_leads_to_because_lima_follows_links() {
        for existing_folder in ["", ".nookat", ".nookat/vm"] {
            let dir = tempfile::tempdir().unwrap();
            let real_home = dir.path().join("h".repeat(80));
            std::fs::create_dir_all(real_home.join(existing_folder)).unwrap();
            let short_home = dir.path().join("h");
            symlink(&real_home, &short_home).unwrap();

            let error = NookatEngine::in_home(&short_home)
                .check_socket_paths_fit()
                .expect_err("must fail");

            let folder = format!("{}/.nookat/vm:", "h".repeat(80));
            assert!(error.contains(&folder), "{error}");
        }
    }
}
