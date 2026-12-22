use super::marked_block::{
    has_block, has_block_with_path_line, with_block, without_blocks, UnterminatedBlock, END_MARKER,
    START_MARKER,
};
use std::collections::BTreeSet;
use std::fs::{self, Permissions};
use std::io::{ErrorKind, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

const ZSH_FILE: &str = ".zprofile";
const BASH_FILES_IN_THE_ORDER_BASH_TRIES_THEM: [&str; 3] =
    [".bash_profile", ".bash_login", ".profile"];
const FISH_FOLDER: &str = ".config/fish";
const FISH_FILE_IN_FISH_FOLDER: &str = "conf.d/nookat.fish";
const FISH_FILE_CONTENT: &[u8] =
    b"contains -- \"$HOME/.nookat/bin\" $PATH; or set -gx PATH $PATH \"$HOME/.nookat/bin\"\n";
const NEW_FILE_MODE_BEFORE_UMASK: u32 = 0o666;

#[derive(Debug)]
pub enum ShellFileChange {
    Write { file: PathBuf, content: Vec<u8> },
    Delete { file: PathBuf },
}

impl ShellFileChange {
    pub fn apply(&self) -> Result<(), String> {
        match self {
            Self::Write { file, content } => replace_atomically(file, content)
                .map_err(|e| format!("Failed to write {}: {}", file.display(), e)),
            Self::Delete { file } => fs::remove_file(file)
                .map_err(|e| format!("Failed to delete {}: {}", file.display(), e)),
        }
    }
}

pub fn changes_to_connect(home: &Path) -> Result<Vec<ShellFileChange>, String> {
    let bash_file = bash_files(home).find(|file| file.is_file());
    let mut changes = Vec::new();

    for file in distinct_files_behind_links(std::iter::once(zsh_file(home)).chain(bash_file))? {
        let content = read_if_present(&file)?.unwrap_or_default();
        let connected = with_block(&content).map_err(|e| unterminated(&file, e))?;
        if connected != content {
            changes.push(ShellFileChange::Write {
                file,
                content: connected,
            });
        }
    }

    if home.join(FISH_FOLDER).is_dir() && !fish_file_is_ours(home)? {
        changes.push(ShellFileChange::Write {
            file: file_behind_links(&fish_file(home))?,
            content: FISH_FILE_CONTENT.to_vec(),
        });
    }

    Ok(changes)
}

pub fn changes_to_disconnect(home: &Path) -> Result<Vec<ShellFileChange>, String> {
    let targets_of_links: Vec<_> = zsh_and_bash_files(home)
        .filter(|file| file.is_symlink())
        .filter_map(|link| fs::canonicalize(link).ok())
        .collect();
    let mut changes = Vec::new();

    for file in distinct_files_behind_links(zsh_and_bash_files_where(home, has_block)?)? {
        let content = read_if_present(&file)?.unwrap_or_default();
        let disconnected = without_blocks(&content).map_err(|e| unterminated(&file, e))?;
        if disconnected.is_empty() && !targets_of_links.contains(&file) {
            changes.push(ShellFileChange::Delete { file });
        } else {
            changes.push(ShellFileChange::Write {
                file,
                content: disconnected,
            });
        }
    }

    let fish_file = fish_file(home);
    if fish_file.is_symlink() || fish_file.exists() {
        changes.push(ShellFileChange::Delete { file: fish_file });
    }

    Ok(changes)
}

pub fn connected_files(home: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = zsh_and_bash_files_where(home, has_block_with_path_line)?;
    if fish_file_is_ours(home)? {
        files.push(fish_file(home));
    }
    Ok(files)
}

fn zsh_and_bash_files_where(
    home: &Path,
    matches: fn(&[u8]) -> Result<bool, UnterminatedBlock>,
) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    for file in zsh_and_bash_files(home) {
        let content = read_if_present(&file)?.unwrap_or_default();
        if matches(&content).map_err(|e| unterminated(&file, e))? {
            files.push(file);
        }
    }
    Ok(files)
}

fn zsh_and_bash_files(home: &Path) -> impl Iterator<Item = PathBuf> + '_ {
    std::iter::once(zsh_file(home)).chain(bash_files(home))
}

fn zsh_file(home: &Path) -> PathBuf {
    home.join(ZSH_FILE)
}

fn bash_files(home: &Path) -> impl Iterator<Item = PathBuf> + '_ {
    BASH_FILES_IN_THE_ORDER_BASH_TRIES_THEM
        .into_iter()
        .map(|name| home.join(name))
}

fn fish_file(home: &Path) -> PathBuf {
    home.join(FISH_FOLDER).join(FISH_FILE_IN_FISH_FOLDER)
}

fn fish_file_is_ours(home: &Path) -> Result<bool, String> {
    Ok(read_if_present(&fish_file(home))?.as_deref() == Some(FISH_FILE_CONTENT))
}

fn unterminated(file: &Path, _: UnterminatedBlock) -> String {
    format!(
        "{} has the line \"{}\" without the line \"{}\" after it. Nookat did not change the file.",
        file.display(),
        START_MARKER,
        END_MARKER
    )
}

fn read_if_present(file: &Path) -> Result<Option<Vec<u8>>, String> {
    match fs::read(file) {
        Ok(content) => Ok(Some(content)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read {}: {}", file.display(), e)),
    }
}

fn distinct_files_behind_links(
    files: impl IntoIterator<Item = PathBuf>,
) -> Result<BTreeSet<PathBuf>, String> {
    files
        .into_iter()
        .map(|file| file_behind_links(&file))
        .collect()
}

fn file_behind_links(file: &Path) -> Result<PathBuf, String> {
    match fs::canonicalize(file) {
        Ok(target) => Ok(target),
        Err(e) if e.kind() == ErrorKind::NotFound && !file.is_symlink() => Ok(file.to_path_buf()),
        Err(e) => Err(format!(
            "Failed to find the file that {} links to: {}",
            file.display(),
            e
        )),
    }
}

fn replace_atomically(file: &Path, content: &[u8]) -> std::io::Result<()> {
    let folder = file.parent().ok_or(ErrorKind::InvalidInput)?;
    fs::create_dir_all(folder)?;

    let mut staged = tempfile::Builder::new()
        .prefix(".nookat-")
        .permissions(Permissions::from_mode(NEW_FILE_MODE_BEFORE_UMASK))
        .tempfile_in(folder)?;
    match fs::metadata(file) {
        Ok(existing) => staged.as_file().set_permissions(existing.permissions())?,
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(e),
    }
    staged.write_all(content)?;
    staged.as_file().sync_all()?;
    staged.persist(file)?;
    Ok(())
}
