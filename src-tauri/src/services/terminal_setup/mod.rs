mod docker_context;
mod journal;
mod links;
mod marked_block;
mod shell_files;

use crate::entities::{CliPlugin, CliPluginState, TerminalFiles};
use crate::services::binary_install::cli_plugins_dir;
use crate::services::colima::NookatEngine;
use journal::all_or_nothing;
use links::{link_unless_occupied, occupant, remove_our_link, Occupant};
use shell_files::{changes_to_connect, changes_to_disconnect, connected_files};
use std::fs;
use std::path::{Path, PathBuf};
use tracing::instrument;

#[cfg(target_os = "macos")]
pub use docker_context::*;

const PLUGINS: [&str; 2] = ["docker-compose", "docker-buildx"];

struct DockerTools {
    engine: PathBuf,
    installed_docker: PathBuf,
    docker_link: PathBuf,
    installed_plugins: PathBuf,
    plugin_links: PathBuf,
}

impl DockerTools {
    fn in_home(home: &Path) -> Self {
        let nookat_engine = NookatEngine::in_home(home);
        let engine = nookat_engine.programs_prefix();
        Self {
            installed_docker: nookat_engine.programs().join("docker"),
            docker_link: nookat_engine.terminal_programs().join("docker"),
            installed_plugins: cli_plugins_dir(&engine),
            plugin_links: home.join(".docker").join("cli-plugins"),
            engine,
        }
    }

    fn check_docker_can_be_linked(&self) -> Result<(), String> {
        if !self.installed_docker.is_file() {
            return Err(format!(
                "Nookat has not installed the Docker CLI: {} does not exist",
                self.installed_docker.display()
            ));
        }
        if occupant(&self.docker_link, &self.engine)? == Occupant::SomethingElse {
            return Err(format!(
                "{} was not created by Nookat, so Nookat does not replace it",
                self.docker_link.display()
            ));
        }
        Ok(())
    }

    fn docker_is_linked(&self) -> Result<bool, String> {
        let is_our_link = matches!(
            occupant(&self.docker_link, &self.engine)?,
            Occupant::OurLink { .. }
        );
        Ok(is_our_link && self.docker_link.is_file())
    }

    fn plugin(&self, name: &str, home: &Path) -> Result<CliPlugin, String> {
        let link = self.plugin_links.join(name);
        let state = match occupant(&link, &self.engine)? {
            Occupant::SomethingElse if link.exists() => CliPluginState::KeptExisting,
            Occupant::SomethingElse => CliPluginState::KeptBrokenLink,
            Occupant::OurLink { .. } if link.is_file() => CliPluginState::Linked,
            Occupant::OurLink { .. } | Occupant::Nothing
                if self.installed_plugins.join(name).is_file() =>
            {
                CliPluginState::CanBeLinked
            }
            Occupant::OurLink { .. } | Occupant::Nothing => CliPluginState::NotInstalled,
        };
        Ok(CliPlugin {
            name: name.to_string(),
            path: shown_in_home(&link, home),
            state,
        })
    }
}

fn shown_in_home(path: &Path, home: &Path) -> String {
    let home_behind_links = fs::canonicalize(home).unwrap_or_else(|_| home.to_path_buf());
    path.strip_prefix(home)
        .or_else(|_| path.strip_prefix(home_behind_links))
        .map_or_else(|_| path.to_path_buf(), |inside| Path::new("~").join(inside))
        .display()
        .to_string()
}

pub fn docker_is_installed(home: &Path) -> bool {
    DockerTools::in_home(home).installed_docker.is_file()
}

#[instrument(skip_all, err)]
pub fn read(home: &Path) -> Result<TerminalFiles, String> {
    let tools = DockerTools::in_home(home);
    let shell_files = connected_files(home)?;
    let docker_is_linked = tools.docker_is_linked()?;

    Ok(TerminalFiles {
        connected: docker_is_linked && !shell_files.is_empty(),
        shell_files: shell_files
            .iter()
            .map(|file| shown_in_home(file, home))
            .collect(),
        plugins: PLUGINS
            .into_iter()
            .map(|name| tools.plugin(name, home))
            .collect::<Result<_, _>>()?,
    })
}

#[instrument(skip_all, err)]
pub fn shell_files_to_change(home: &Path) -> Result<Vec<String>, String> {
    Ok(changes_to_connect(home)?
        .iter()
        .map(|change| shown_in_home(change.file(), home))
        .collect())
}

fn check_everything_can_be_read(home: &Path) -> Result<(), String> {
    read(home).map(|_| ())
}

#[instrument(skip_all, err)]
pub fn connect(home: &Path) -> Result<TerminalFiles, String> {
    let tools = DockerTools::in_home(home);
    tools.check_docker_can_be_linked()?;
    check_everything_can_be_read(home)?;
    let shell_file_changes = changes_to_connect(home)?;

    all_or_nothing(|journal| {
        link_unless_occupied(
            journal,
            &tools.docker_link,
            &tools.installed_docker,
            &tools.engine,
        )?;
        for name in PLUGINS {
            let installed = tools.installed_plugins.join(name);
            if installed.is_file() {
                let link = tools.plugin_links.join(name);
                link_unless_occupied(journal, &link, &installed, &tools.engine)?;
            }
        }
        for change in shell_file_changes {
            change.apply(journal)?;
        }
        Ok(())
    })?;

    read(home)
}

#[instrument(skip_all, err)]
pub fn disconnect(home: &Path) -> Result<TerminalFiles, String> {
    let tools = DockerTools::in_home(home);
    check_everything_can_be_read(home)?;
    let shell_file_changes = changes_to_disconnect(home)?;

    all_or_nothing(|journal| {
        for change in shell_file_changes {
            change.apply(journal)?;
        }
        for name in PLUGINS {
            remove_our_link(journal, &tools.plugin_links.join(name), &tools.engine)?;
        }
        remove_our_link(journal, &tools.docker_link, &tools.engine)
    })?;

    read(home)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::Permissions;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use std::process::Command;
    use tempfile::TempDir;

    const BLOCK: &str =
        "# >>> nookat >>>\nexport PATH=\"$PATH:$HOME/.nookat/bin\"\n# <<< nookat <<<\n";

    struct Home(TempDir);

    impl Home {
        fn empty() -> Self {
            Self(tempfile::tempdir().unwrap())
        }

        fn with_docker() -> Self {
            let home = Self::empty();
            home.install("bin/docker");
            home
        }

        fn path(&self) -> &Path {
            self.0.path()
        }

        fn at(&self, name: &str) -> PathBuf {
            self.path().join(name)
        }

        fn write(&self, name: &str, content: impl AsRef<[u8]>) {
            let file = self.at(name);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, content).unwrap();
        }

        fn install(&self, program: &str) {
            let name = format!(".nookat/engine/{program}");
            self.write(&name, "#!/bin/sh\n");
            fs::set_permissions(self.at(&name), Permissions::from_mode(0o755)).unwrap();
        }

        fn link(&self, name: &str, target: impl AsRef<Path>) {
            let link = self.at(name);
            fs::create_dir_all(link.parent().unwrap()).unwrap();
            symlink(target, link).unwrap();
        }

        fn read(&self, name: &str) -> Vec<u8> {
            fs::read(self.at(name)).unwrap()
        }

        fn has(&self, name: &str) -> bool {
            fs::symlink_metadata(self.at(name)).is_ok()
        }

        fn mode(&self, name: &str) -> u32 {
            fs::metadata(self.at(name)).unwrap().permissions().mode() & 0o777
        }

        fn names(&self) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(self.path())
                .unwrap()
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        }

        fn everything(&self) -> Vec<Entry> {
            let mut entries = Vec::new();
            let mut folders = vec![self.path().to_path_buf()];
            while let Some(folder) = folders.pop() {
                for entry in fs::read_dir(folder).unwrap() {
                    let path = entry.unwrap().path();
                    let metadata = fs::symlink_metadata(&path).unwrap();
                    let content = if metadata.is_symlink() {
                        let target = fs::read_link(&path).unwrap();
                        target.into_os_string().into_encoded_bytes()
                    } else if metadata.is_dir() {
                        folders.push(path.clone());
                        Vec::new()
                    } else {
                        fs::read(&path).unwrap()
                    };
                    entries.push(Entry {
                        path,
                        mode: metadata.permissions().mode(),
                        content,
                    });
                }
            }
            entries.sort();
            entries
        }

        fn while_read_only<T>(&self, folder: &str, action: impl FnOnce() -> T) -> T {
            let folder = self.at(folder);
            let original = fs::metadata(&folder).unwrap().permissions();
            fs::set_permissions(&folder, Permissions::from_mode(0o555)).unwrap();
            let result = action();
            fs::set_permissions(&folder, original).unwrap();
            result
        }
    }

    #[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
    struct Entry {
        path: PathBuf,
        mode: u32,
        content: Vec<u8>,
    }

    fn plugin_states(setup: &TerminalFiles) -> Vec<(&str, CliPluginState)> {
        setup
            .plugins
            .iter()
            .map(|plugin| (plugin.name.as_str(), plugin.state.clone()))
            .collect()
    }

    #[test]
    fn connecting_an_empty_home_creates_only_the_zsh_file_and_the_docker_link() {
        let home = Home::with_docker();
        assert!(!read(home.path()).unwrap().connected);

        let setup = connect(home.path()).unwrap();

        assert_eq!(home.names(), [".nookat", ".zprofile"]);
        assert_eq!(home.read(".zprofile"), BLOCK.as_bytes());
        assert_eq!(
            fs::read_link(home.at(".nookat/bin/docker")).unwrap(),
            home.at(".nookat/engine/bin/docker")
        );
        assert!(setup.connected);
        assert_eq!(setup.shell_files, ["~/.zprofile"]);
        assert_eq!(
            plugin_states(&setup),
            [
                ("docker-compose", CliPluginState::NotInstalled),
                ("docker-buildx", CliPluginState::NotInstalled),
            ]
        );
    }

    #[test]
    fn connecting_twice_leaves_one_block_in_every_file() {
        let home = Home::with_docker();
        home.write(".profile", "a=1");
        home.write(".config/fish/config.fish", "");

        let once = connect(home.path()).unwrap();
        let profile = home.read(".profile");
        let twice = connect(home.path()).unwrap();

        assert_eq!(once, twice);
        assert_eq!(home.read(".zprofile"), BLOCK.as_bytes());
        assert_eq!(home.read(".profile"), profile);
    }

    #[test]
    fn the_only_bash_file_gets_the_block_and_no_other_is_created() {
        let home = Home::with_docker();
        home.write(".profile", "a=1\n");

        connect(home.path()).unwrap();

        assert_eq!(home.read(".profile"), format!("a=1\n{BLOCK}").as_bytes());
        assert!(!home.has(".bash_profile"));
        assert!(!home.has(".bash_login"));
    }

    #[test]
    fn only_the_first_bash_file_that_exists_gets_the_block() {
        let home = Home::with_docker();
        home.write(".bash_login", "login\n");
        home.write(".profile", "profile\n");

        connect(home.path()).unwrap();

        assert_eq!(
            home.read(".bash_login"),
            format!("login\n{BLOCK}").as_bytes()
        );
        assert_eq!(home.read(".profile"), b"profile\n");
    }

    #[test]
    fn a_shell_that_reads_the_file_finds_docker_behind_the_programs_of_the_user() {
        let home = Home::with_docker();
        home.write(".profile", "a=1");
        home.write("tools/other", "");
        connect(home.path()).unwrap();

        let output = Command::new("/bin/sh")
            .args([
                "-c",
                r#". "$HOME/.profile"; command -v docker; echo "$PATH""#,
            ])
            .env_clear()
            .env("HOME", home.path())
            .env("PATH", home.at("tools"))
            .output()
            .unwrap();

        assert!(output.status.success(), "{output:?}");
        assert_eq!(
            String::from_utf8(output.stdout).unwrap(),
            format!(
                "{}\n{}:{}\n",
                home.at(".nookat/bin/docker").display(),
                home.at("tools").display(),
                home.at(".nookat/bin").display()
            )
        );
    }

    #[test]
    fn fish_gets_its_own_file_only_when_fish_is_set_up() {
        let home = Home::with_docker();
        home.write(".config/fish/config.fish", "set a 1\n");

        let setup = connect(home.path()).unwrap();

        let fish_file = ".config/fish/conf.d/nookat.fish";
        assert_eq!(
            String::from_utf8(home.read(fish_file)).unwrap(),
            "contains -- \"$HOME/.nookat/bin\" $PATH; or set -gx PATH $PATH \"$HOME/.nookat/bin\"\n"
        );
        assert!(setup.shell_files.contains(&format!("~/{fish_file}")));

        disconnect(home.path()).unwrap();

        assert!(!home.has(fish_file));
        assert_eq!(home.read(".config/fish/config.fish"), b"set a 1\n");
    }

    #[test]
    fn installed_plugins_are_linked_and_unlinked() {
        let home = Home::with_docker();
        home.install("cli-plugins/docker-compose");
        assert_eq!(
            plugin_states(&read(home.path()).unwrap()),
            [
                ("docker-compose", CliPluginState::CanBeLinked),
                ("docker-buildx", CliPluginState::NotInstalled),
            ]
        );

        let connected = connect(home.path()).unwrap();

        assert_eq!(
            plugin_states(&connected),
            [
                ("docker-compose", CliPluginState::Linked),
                ("docker-buildx", CliPluginState::NotInstalled),
            ]
        );
        assert_eq!(
            fs::read_link(home.at(".docker/cli-plugins/docker-compose")).unwrap(),
            home.at(".nookat/engine/cli-plugins/docker-compose")
        );
        assert!(!home.has(".docker/cli-plugins/docker-buildx"));

        let disconnected = disconnect(home.path()).unwrap();

        assert!(!disconnected.connected);
        assert!(!home.has(".docker/cli-plugins/docker-compose"));
        assert!(!home.has(".nookat/bin/docker"));
        assert!(home.has(".nookat/engine/cli-plugins/docker-compose"));
        assert!(home.has(".nookat/engine/bin/docker"));
    }

    #[test]
    fn plugins_of_other_programs_stay_through_connect_and_disconnect() {
        let compose = ".docker/cli-plugins/docker-compose";
        let buildx = ".docker/cli-plugins/docker-buildx";
        let compose_kept = ("docker-compose", CliPluginState::KeptExisting);
        let buildx_kept = ("docker-buildx", CliPluginState::KeptExisting);
        let buildx_kept_broken = ("docker-buildx", CliPluginState::KeptBrokenLink);

        let with_other_links = Home::with_docker();
        with_other_links.install("cli-plugins/docker-compose");
        with_other_links.install("cli-plugins/docker-buildx");
        with_other_links.write("OrbStack/docker-compose", "orbstack");
        let orbstack = with_other_links.at("OrbStack/docker-compose");
        with_other_links.link(compose, &orbstack);
        with_other_links.link(buildx, "/gone/docker-buildx");

        let with_a_file = Home::with_docker();
        with_a_file.install("cli-plugins/docker-compose");
        with_a_file.write(compose, "a regular file");
        with_a_file.write(buildx, "another regular file");

        for change in [connect, disconnect] {
            assert_eq!(
                plugin_states(&change(with_other_links.path()).unwrap()),
                [compose_kept.clone(), buildx_kept_broken.clone()]
            );
            assert_eq!(
                fs::read_link(with_other_links.at(compose)).unwrap(),
                orbstack
            );
            assert_eq!(
                fs::read_link(with_other_links.at(buildx)).unwrap(),
                Path::new("/gone/docker-buildx")
            );

            assert_eq!(
                plugin_states(&change(with_a_file.path()).unwrap()),
                [compose_kept.clone(), buildx_kept.clone()]
            );
            assert_eq!(with_a_file.read(compose), b"a regular file");
            assert_eq!(with_a_file.read(buildx), b"another regular file");
        }
    }

    #[test]
    fn disconnecting_gives_back_every_byte_and_the_permissions() {
        for original in [
            b"a=1\n".as_slice(),
            b"a=1",
            b"\xff\xfe not utf-8",
            b"\xff\xfe not utf-8\n",
        ] {
            let home = Home::with_docker();
            for file in [".zprofile", ".bash_profile"] {
                home.write(file, original);
                fs::set_permissions(home.at(file), Permissions::from_mode(0o600)).unwrap();
            }
            let names = home.names();

            connect(home.path()).unwrap();
            for file in [".zprofile", ".bash_profile"] {
                assert_ne!(home.read(file), original);
                assert_eq!(home.mode(file), 0o600);
            }
            assert_eq!(home.names(), names);

            disconnect(home.path()).unwrap();
            for file in [".zprofile", ".bash_profile"] {
                assert_eq!(home.read(file), original);
                assert_eq!(home.mode(file), 0o600);
            }
            assert_eq!(home.names(), names);
        }
    }

    #[test]
    fn a_zsh_file_that_did_not_exist_is_gone_after_disconnecting() {
        let home = Home::with_docker();
        connect(home.path()).unwrap();

        let setup = disconnect(home.path()).unwrap();

        assert_eq!(home.names(), [".nookat"]);
        assert!(!setup.connected);
        assert!(setup.shell_files.is_empty());
    }

    #[test]
    fn disconnecting_a_home_that_was_never_connected_changes_nothing() {
        let home = Home::empty();
        home.write(".zprofile", "");

        disconnect(home.path()).unwrap();

        assert_eq!(home.names(), [".zprofile"]);
    }

    #[test]
    fn a_linked_shell_file_stays_a_link_and_its_target_changes() {
        for original in ["a=1", ""] {
            let home = Home::with_docker();
            home.write("dotfiles/zprofile", original);
            home.link(".zprofile", "dotfiles/zprofile");

            connect(home.path()).unwrap();

            assert!(home.at(".zprofile").is_symlink());
            assert!(!home.at("dotfiles/zprofile").is_symlink());
            let target = String::from_utf8(home.read("dotfiles/zprofile")).unwrap();
            assert!(target.contains(BLOCK.trim_end()), "{target}");

            disconnect(home.path()).unwrap();

            assert!(home.at(".zprofile").is_symlink());
            assert_eq!(home.read("dotfiles/zprofile"), original.as_bytes());
        }
    }

    #[test]
    fn a_shell_file_that_links_to_nothing_is_an_error_and_changes_nothing() {
        let home = Home::with_docker();
        home.link(".zprofile", "dotfiles/zprofile");

        let error = connect(home.path()).expect_err("must fail");

        assert!(error.contains(".zprofile"), "{error}");
        assert_eq!(home.names(), [".nookat", ".zprofile"]);
        assert!(!home.has(".nookat/bin"));
    }

    #[test]
    fn a_start_marker_without_an_end_marker_is_an_error_and_changes_nothing() {
        let broken = "a=1\n# >>> nookat >>>\nb=2\n";
        let home = Home::with_docker();
        home.write(".zprofile", "z=1\n");
        home.write(".profile", broken);

        for change in [connect, disconnect] {
            let error = change(home.path()).expect_err("must fail");

            assert!(
                error.contains(home.at(".profile").to_str().unwrap()),
                "{error}"
            );
            assert_eq!(home.read(".profile"), broken.as_bytes());
            assert_eq!(home.read(".zprofile"), b"z=1\n");
            assert!(!home.has(".nookat/bin"));
        }
    }

    #[test]
    fn a_broken_shell_file_that_would_not_get_the_block_is_an_error_and_changes_nothing() {
        let broken = "# >>> nookat >>>\nb=2\n";
        let home = Home::with_docker();
        home.write(".zprofile", "z=1\n");
        home.write(".bash_profile", "a=1\n");
        home.write(".profile", broken);

        for change in [connect, disconnect] {
            let error = change(home.path()).expect_err("must fail");

            assert!(
                error.contains(home.at(".profile").to_str().unwrap()),
                "{error}"
            );
            assert_eq!(home.read(".zprofile"), b"z=1\n");
            assert_eq!(home.read(".bash_profile"), b"a=1\n");
            assert_eq!(home.read(".profile"), broken.as_bytes());
            assert!(!home.has(".nookat/bin"));
        }
    }

    #[test]
    fn connecting_with_an_unreadable_plugin_folder_is_an_error_and_changes_nothing() {
        let home = Home::with_docker();
        home.write(".docker", "not a folder");

        let error = connect(home.path()).expect_err("must fail");

        assert!(error.contains(".docker/cli-plugins"), "{error}");
        assert_eq!(home.names(), [".docker", ".nookat"]);
        assert!(!home.has(".nookat/bin"));
    }

    #[test]
    fn disconnecting_with_an_unreadable_plugin_folder_is_an_error_and_changes_nothing() {
        let home = Home::with_docker();
        connect(home.path()).unwrap();
        home.write(".docker", "not a folder");

        let error = disconnect(home.path()).expect_err("must fail");

        assert!(error.contains(".docker/cli-plugins"), "{error}");
        assert_eq!(home.read(".zprofile"), BLOCK.as_bytes());
        assert!(home.has(".nookat/bin/docker"));
    }

    #[test]
    fn disconnecting_with_an_unreadable_terminal_folder_is_an_error_and_changes_nothing() {
        let compose = ".docker/cli-plugins/docker-compose";
        let home = Home::with_docker();
        home.install("cli-plugins/docker-compose");
        home.link(
            compose,
            home.at(".nookat/engine/cli-plugins/docker-compose"),
        );
        home.write(".nookat/bin", "not a folder");

        let error = disconnect(home.path()).expect_err("must fail");

        assert!(error.contains(".nookat/bin/docker"), "{error}");
        assert!(home.has(compose));
    }

    #[test]
    fn a_block_without_our_line_is_not_connected_until_connect_restores_it() {
        let altered = format!("a=1\n{}b=2\n", BLOCK.replace("export", "# export"));
        let home = Home::with_docker();
        connect(home.path()).unwrap();
        home.write(".zprofile", &altered);

        let setup = read(home.path()).unwrap();
        assert!(!setup.connected);
        assert!(setup.shell_files.is_empty());

        assert!(connect(home.path()).unwrap().connected);
        assert_eq!(
            home.read(".zprofile"),
            format!("a=1\n{BLOCK}b=2\n").as_bytes()
        );

        home.write(".zprofile", &altered);
        disconnect(home.path()).unwrap();
        assert_eq!(home.read(".zprofile"), b"a=1\nb=2\n");
    }

    #[test]
    fn a_shell_file_that_another_one_links_to_is_never_deleted() {
        for link in [".zprofile", ".bash_profile"] {
            for original in ["", "a=1", "a=1\n"] {
                let home = Home::with_docker();
                home.write(".profile", original);
                home.link(link, ".profile");

                for _ in 0..2 {
                    assert!(connect(home.path()).unwrap().connected);
                    let connected = String::from_utf8(home.read(".profile")).unwrap();
                    assert_eq!(connected.matches(BLOCK.trim_end()).count(), 1);

                    disconnect(home.path()).unwrap();
                    assert!(home.at(link).is_symlink());
                    assert_eq!(home.read(".profile"), original.as_bytes());
                }
            }
        }
    }

    #[test]
    fn a_shell_file_that_cannot_be_written_leaves_the_home_as_it_was() {
        let home = Home::with_docker();
        home.install("cli-plugins/docker-compose");
        home.write(".bash_profile", "a=1\n");
        home.write("read-only/zprofile", "z=1\n");
        home.link(".zprofile", "read-only/zprofile");

        for change in [connect, disconnect] {
            let before = home.everything();

            let error = home
                .while_read_only("read-only", || change(home.path()))
                .expect_err("must fail");

            assert!(error.contains("read-only/zprofile"), "{error}");
            assert_eq!(home.everything(), before);
            connect(home.path()).unwrap();
        }
    }

    #[test]
    fn a_plugin_folder_that_cannot_be_written_leaves_the_home_as_it_was() {
        let home = Home::with_docker();
        home.install("cli-plugins/docker-compose");
        fs::create_dir_all(home.at(".docker/cli-plugins")).unwrap();
        home.write(".config/fish/config.fish", "");

        for change in [connect, disconnect] {
            let before = home.everything();

            let error = home
                .while_read_only(".docker/cli-plugins", || change(home.path()))
                .expect_err("must fail");

            assert!(error.contains("docker-compose"), "{error}");
            assert_eq!(home.everything(), before);
            connect(home.path()).unwrap();
            fs::set_permissions(home.at(".zprofile"), Permissions::from_mode(0o600)).unwrap();
        }
    }

    #[test]
    fn a_failed_connect_puts_back_our_link_to_an_older_place() {
        let home = Home::with_docker();
        home.link(".nookat/bin/docker", home.at(".nookat/engine/old/docker"));
        home.write("read-only/zprofile", "");
        home.link(".zprofile", "read-only/zprofile");
        let before = home.everything();

        home.while_read_only("read-only", || connect(home.path()))
            .expect_err("must fail");

        assert_eq!(home.everything(), before);
    }

    #[test]
    fn a_linked_fish_file_stays_a_link_and_only_our_line_leaves_its_target() {
        let fish_file = ".config/fish/conf.d/nookat.fish";
        for lines_of_the_user in ["", "set a 1\n"] {
            let home = Home::with_docker();
            home.write(".config/fish/config.fish", "");
            connect(home.path()).unwrap();
            let our_line = String::from_utf8(home.read(fish_file)).unwrap();
            home.write(
                "dotfiles/nookat.fish",
                format!("{lines_of_the_user}{our_line}"),
            );
            fs::remove_file(home.at(fish_file)).unwrap();
            home.link(fish_file, home.at("dotfiles/nookat.fish"));

            for _ in 0..2 {
                disconnect(home.path()).unwrap();

                assert!(home.at(fish_file).is_symlink());
                assert_eq!(
                    home.read("dotfiles/nookat.fish"),
                    lines_of_the_user.as_bytes()
                );
            }
        }
    }

    #[test]
    fn connecting_writes_through_a_linked_fish_file() {
        let fish_file = ".config/fish/conf.d/nookat.fish";
        let home = Home::with_docker();
        home.write("dotfiles/nookat.fish", "");
        home.link(fish_file, home.at("dotfiles/nookat.fish"));

        let setup = connect(home.path()).unwrap();

        assert!(home.at(fish_file).is_symlink());
        assert!(!home.read("dotfiles/nookat.fish").is_empty());
        assert!(setup.shell_files.contains(&format!("~/{fish_file}")));
    }

    #[test]
    fn disconnecting_keeps_a_fish_file_that_links_to_nothing() {
        let fish_file = ".config/fish/conf.d/nookat.fish";
        let home = Home::with_docker();
        home.link(fish_file, "/gone/nookat.fish");

        disconnect(home.path()).unwrap();

        assert!(home.at(fish_file).is_symlink());
    }

    #[test]
    fn connecting_keeps_the_lines_of_the_user_in_a_linked_fish_file() {
        let fish_file = ".config/fish/conf.d/nookat.fish";
        for lines_of_the_user in ["set a 1\n", "set a 1"] {
            let home = Home::with_docker();
            home.write("dotfiles/nookat.fish", lines_of_the_user);
            home.link(fish_file, home.at("dotfiles/nookat.fish"));

            for _ in 0..2 {
                assert!(connect(home.path()).unwrap().connected);
                let connected = String::from_utf8(home.read("dotfiles/nookat.fish")).unwrap();
                assert!(connected.starts_with("set a 1\n"), "{connected}");
                assert_eq!(connected.matches("contains --").count(), 1, "{connected}");
            }

            disconnect(home.path()).unwrap();
            assert_eq!(home.read("dotfiles/nookat.fish"), b"set a 1\n");
        }
    }

    #[test]
    fn the_plan_names_the_files_that_connecting_changes() {
        let home = Home::with_docker();
        home.write(".bash_profile", "a=1\n");
        home.write(".profile", "b=1\n");
        home.write(".config/fish/config.fish", "");
        let before = home.everything();

        let planned = shell_files_to_change(home.path()).unwrap();

        assert_eq!(home.everything(), before);
        let mut changed = connect(home.path()).unwrap().shell_files;
        let mut planned_in_order = planned.clone();
        changed.sort();
        planned_in_order.sort();
        assert_eq!(planned_in_order, changed);
        assert!(shell_files_to_change(home.path()).unwrap().is_empty());
    }

    #[test]
    fn docker_that_nookat_did_not_install_is_an_error_and_changes_nothing() {
        let home = Home::empty();
        assert!(!docker_is_installed(home.path()));
        assert!(docker_is_installed(Home::with_docker().path()));
        home.write(".profile", "a=1\n");

        let error = connect(home.path()).expect_err("must fail");

        assert!(error.contains(".nookat/engine/bin/docker"), "{error}");
        assert_eq!(home.names(), [".profile"]);
        assert_eq!(home.read(".profile"), b"a=1\n");
    }

    #[test]
    fn a_docker_in_the_terminal_folder_that_is_not_our_link_is_never_replaced() {
        let home = Home::with_docker();
        home.write(".nookat/bin/docker", "something else");

        let error = connect(home.path()).expect_err("must fail");
        assert!(error.contains(".nookat/bin/docker"), "{error}");
        assert!(!home.has(".zprofile"));

        disconnect(home.path()).unwrap();
        assert_eq!(home.read(".nookat/bin/docker"), b"something else");
    }

    #[test]
    fn the_frontend_gets_the_plugin_states_in_snake_case() {
        let states = [
            CliPluginState::Linked,
            CliPluginState::CanBeLinked,
            CliPluginState::KeptExisting,
            CliPluginState::KeptBrokenLink,
            CliPluginState::NotInstalled,
        ];
        assert_eq!(
            serde_json::to_value(states).unwrap(),
            serde_json::json!([
                "linked",
                "can_be_linked",
                "kept_existing",
                "kept_broken_link",
                "not_installed"
            ])
        );
    }
}
