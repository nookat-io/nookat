use crate::services::binary_install::uninstall_releases;
use crate::services::colima::NookatEngine;
use std::fs;
use std::io::{ErrorKind, Result as IoResult};
use std::path::Path;
use std::time::Duration;
use tracing::{debug, instrument};

const ATTEMPTS: u32 = 5;
const PAUSE: Duration = Duration::from_millis(200);

#[instrument(skip_all, err)]
pub async fn delete_vm_folder(engine: &NookatEngine) -> Result<(), String> {
    delete_folder(&engine.colima_home()).await
}

#[instrument(skip_all, err)]
pub async fn delete_programs(engine: &NookatEngine, keep_for_colima: bool) -> Result<(), String> {
    delete_folder(&engine.docker_config()).await?;
    if !keep_for_colima {
        let prefix = engine.programs_prefix();
        delete_folder(&prefix).await?;
        uninstall_releases(&prefix);
    }
    let _ = fs::remove_dir(engine.terminal_programs());
    Ok(())
}

async fn delete_folder(folder: &Path) -> Result<(), String> {
    let mut attempt = 1;
    loop {
        let to_delete = folder.to_path_buf();
        let deleted = tokio::task::spawn_blocking(move || delete_with_contents(&to_delete))
            .await
            .map_err(|e| format!("Deleting {} stopped: {}", folder.display(), e))?;
        match deleted {
            Ok(()) => return Ok(()),
            Err(e) if attempt == ATTEMPTS => {
                return Err(format!("Failed to delete {}: {}", folder.display(), e));
            }
            Err(e) => debug!("Deleting {} again after: {}", folder.display(), e),
        }
        attempt += 1;
        tokio::time::sleep(PAUSE).await;
    }
}

fn delete_with_contents(folder: &Path) -> IoResult<()> {
    let entries = match fs::read_dir(folder) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        entries => entries?,
    };
    for entry in entries {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            fs::remove_dir_all(entry.path())?;
        } else {
            fs::remove_file(entry.path())?;
        }
    }

    let is_a_link_of_the_user = fs::symlink_metadata(folder)?.is_symlink();
    if is_a_link_of_the_user {
        return Ok(());
    }
    fs::remove_dir(folder)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use tempfile::TempDir;

    struct Home(TempDir);

    impl Home {
        fn with(files: &[&str]) -> Self {
            let home = Self(tempfile::tempdir().unwrap());
            for file in files {
                let file = home.0.path().join(file);
                fs::create_dir_all(file.parent().unwrap()).unwrap();
                fs::write(file, "content").unwrap();
            }
            home
        }

        fn engine(&self) -> NookatEngine {
            NookatEngine::in_home(self.0.path())
        }

        fn has(&self, name: &str) -> bool {
            fs::symlink_metadata(self.0.path().join(name)).is_ok()
        }
    }

    const EVERYTHING: [&str; 7] = [
        ".nookat/config.json",
        ".nookat/logs/nookat.log",
        ".nookat/vm/_lima/_disks/colima-nookat/datadisk",
        ".nookat/docker/config.json",
        ".nookat/engine/bin/colima",
        ".nookat/.nookat-downloads/digest",
        ".colima/default/colima.yaml",
    ];

    #[tokio::test]
    async fn the_vm_folder_goes_and_everything_else_stays() {
        let home = Home::with(&EVERYTHING);

        delete_vm_folder(&home.engine()).await.unwrap();

        assert!(!home.has(".nookat/vm"));
        for file in EVERYTHING.iter().filter(|file| !file.contains("/vm/")) {
            assert!(home.has(file), "{file}");
        }
    }

    #[tokio::test]
    async fn the_programs_go_and_the_settings_and_logs_stay() {
        let home = Home::with(&EVERYTHING);
        fs::create_dir_all(home.0.path().join(".nookat/bin")).unwrap();

        delete_programs(&home.engine(), false).await.unwrap();

        for gone in ["docker", "engine", ".nookat-downloads", "bin"] {
            assert!(!home.has(&format!(".nookat/{gone}")), "{gone}");
        }
        for kept in [".nookat/config.json", ".nookat/logs/nookat.log"] {
            assert!(home.has(kept), "{kept}");
        }
        assert!(home.has(".colima/default/colima.yaml"));
    }

    #[tokio::test]
    async fn programs_the_colima_of_the_user_needs_stay() {
        let home = Home::with(&EVERYTHING);

        delete_programs(&home.engine(), true).await.unwrap();

        assert!(home.has(".nookat/engine/bin/colima"));
        assert!(!home.has(".nookat/docker"));
    }

    #[tokio::test]
    async fn a_program_of_the_user_next_to_the_docker_link_stays() {
        let home = Home::with(&[".nookat/bin/mine"]);

        delete_programs(&home.engine(), false).await.unwrap();

        assert!(home.has(".nookat/bin/mine"));
    }

    #[tokio::test]
    async fn deleting_what_is_not_there_succeeds() {
        let home = Home::with(&[]);

        delete_vm_folder(&home.engine()).await.unwrap();
        delete_programs(&home.engine(), false).await.unwrap();
    }

    #[tokio::test]
    async fn a_vm_folder_moved_behind_a_link_is_emptied_and_the_link_stays() {
        let home = Home::with(&[
            "disk/vm/_lima/colima-nookat/diffdisk",
            ".nookat/config.json",
        ]);
        let elsewhere = home.0.path().join("disk/vm");
        symlink(&elsewhere, home.0.path().join(".nookat/vm")).unwrap();

        delete_vm_folder(&home.engine()).await.unwrap();

        assert!(home.has(".nookat/vm"));
        assert_eq!(fs::read_dir(elsewhere).unwrap().count(), 0);
    }

    #[tokio::test]
    async fn links_inside_the_folder_are_not_followed() {
        let home = Home::with(&["project/code.rs", ".nookat/vm/nookat/colima.yaml"]);
        let project = home.0.path().join("project");
        symlink(&project, home.0.path().join(".nookat/vm/project")).unwrap();

        delete_vm_folder(&home.engine()).await.unwrap();

        assert!(home.has("project/code.rs"));
        assert!(!home.has(".nookat/vm"));
    }

    #[tokio::test]
    async fn names_the_folder_it_could_not_delete() {
        let home = Home::with(&[".nookat/vm/nookat/colima.yaml"]);
        let locked = home.0.path().join(".nookat/vm/nookat");
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).unwrap();

        let result = delete_vm_folder(&home.engine()).await;
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();

        let runs_as_root = result.is_ok();
        assert!(
            runs_as_root || result.is_err_and(|e| e.contains(".nookat/vm")),
            "the error names the folder"
        );
    }
}
