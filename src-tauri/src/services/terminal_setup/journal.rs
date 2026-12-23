use std::fs::{self, Permissions};
use std::io::{self, ErrorKind, Write};
use std::os::unix::fs::{symlink, PermissionsExt};
use std::path::{Path, PathBuf};

const NEW_FILE_MODE_BEFORE_UMASK: u32 = 0o666;

enum Previous {
    Nothing,
    Link {
        target: PathBuf,
    },
    File {
        content: Vec<u8>,
        permissions: Permissions,
    },
}

enum Step {
    CreatedFolder(PathBuf),
    Changed { path: PathBuf, previous: Previous },
}

#[derive(Default)]
pub struct Journal {
    steps: Vec<Step>,
}

pub fn all_or_nothing(
    change: impl FnOnce(&mut Journal) -> Result<(), String>,
) -> Result<(), String> {
    let mut journal = Journal::default();
    change(&mut journal).map_err(|error| {
        let failures = journal.undo();
        if failures.is_empty() {
            error
        } else {
            format!(
                "{error}. Nookat could not undo every change: {}",
                failures.join(", ")
            )
        }
    })
}

impl Journal {
    pub fn write_file(&mut self, file: &Path, content: &[u8]) -> Result<(), String> {
        self.create_folder_of(file)?;
        self.change(file, "write", |previous| {
            let permissions = match previous {
                Previous::File { permissions, .. } => Some(permissions),
                Previous::Nothing | Previous::Link { .. } => None,
            };
            replace_atomically(file, content, permissions)
        })
    }

    pub fn create_link(&mut self, link: &Path, target: &Path) -> Result<(), String> {
        self.create_folder_of(link)?;
        self.change(link, "link", |_| symlink(target, link))
    }

    pub fn remove(&mut self, path: &Path) -> Result<(), String> {
        self.change(path, "remove", |_| fs::remove_file(path))
    }

    fn change(
        &mut self,
        path: &Path,
        verb: &str,
        action: impl FnOnce(&Previous) -> io::Result<()>,
    ) -> Result<(), String> {
        let previous = previous_at(path)
            .and_then(|previous| action(&previous).map(|()| previous))
            .map_err(|e| format!("Failed to {verb} {}: {e}", path.display()))?;
        self.steps.push(Step::Changed {
            path: path.to_path_buf(),
            previous,
        });
        Ok(())
    }

    fn create_folder_of(&mut self, path: &Path) -> Result<(), String> {
        match path.parent() {
            Some(folder) => self.create_folder(folder),
            None => Ok(()),
        }
    }

    fn create_folder(&mut self, folder: &Path) -> Result<(), String> {
        if folder.is_dir() {
            return Ok(());
        }
        self.create_folder_of(folder)?;
        fs::create_dir(folder)
            .map_err(|e| format!("Failed to create {}: {}", folder.display(), e))?;
        self.steps.push(Step::CreatedFolder(folder.to_path_buf()));
        Ok(())
    }

    fn undo(self) -> Vec<String> {
        self.steps
            .iter()
            .rev()
            .filter_map(|step| step.undo().err())
            .collect()
    }
}

impl Step {
    fn undo(&self) -> Result<(), String> {
        let (path, result) = match self {
            Self::CreatedFolder(folder) => (folder, fs::remove_dir(folder)),
            Self::Changed { path, previous } => (path, previous.put_back(path)),
        };
        result.map_err(|e| format!("{}: {}", path.display(), e))
    }
}

impl Previous {
    fn put_back(&self, path: &Path) -> io::Result<()> {
        match self {
            Self::Nothing => fs::remove_file(path),
            Self::Link { target } => symlink(target, path),
            Self::File {
                content,
                permissions,
            } => replace_atomically(path, content, Some(permissions)),
        }
    }
}

fn previous_at(path: &Path) -> io::Result<Previous> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_symlink() => Ok(Previous::Link {
            target: fs::read_link(path)?,
        }),
        Ok(metadata) => Ok(Previous::File {
            content: fs::read(path)?,
            permissions: metadata.permissions(),
        }),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Previous::Nothing),
        Err(e) => Err(e),
    }
}

fn replace_atomically(
    file: &Path,
    content: &[u8],
    permissions: Option<&Permissions>,
) -> io::Result<()> {
    let folder = file.parent().ok_or(ErrorKind::InvalidInput)?;
    let mut staged = tempfile::Builder::new()
        .prefix(".nookat-")
        .permissions(Permissions::from_mode(NEW_FILE_MODE_BEFORE_UMASK))
        .tempfile_in(folder)?;
    if let Some(permissions) = permissions {
        staged.as_file().set_permissions(permissions.clone())?;
    }
    staged.write_all(content)?;
    staged.as_file().sync_all()?;
    staged.persist(file)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_change_that_cannot_be_undone_is_named_next_to_the_first_error() {
        let home = tempfile::tempdir().unwrap();
        let folder = home.path().join("new");
        let file = folder.join("file");

        let error = all_or_nothing(|journal| {
            journal.write_file(&file, b"a")?;
            fs::write(folder.join("of-the-user"), "b").unwrap();
            Err("the first error".to_string())
        })
        .expect_err("must fail");

        assert!(error.starts_with("the first error. "), "{error}");
        assert!(error.contains(folder.to_str().unwrap()), "{error}");
        assert!(!file.exists());
        assert!(folder.join("of-the-user").exists());
    }
}
