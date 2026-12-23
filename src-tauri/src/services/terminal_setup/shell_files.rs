use super::journal::Journal;
use super::marked_block::{
    has_block, has_block_with_path_line, with_block, without_blocks, UnterminatedBlock, END_MARKER,
    START_MARKER,
};
use std::collections::BTreeSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

const ZSH_FILE: &str = ".zprofile";
const BASH_FILES_IN_THE_ORDER_BASH_TRIES_THEM: [&str; 3] =
    [".bash_profile", ".bash_login", ".profile"];
const FISH_FOLDER: &str = ".config/fish";
const FISH_FILE_IN_FISH_FOLDER: &str = "conf.d/nookat.fish";
const FISH_FILE_CONTENT: &[u8] =
    b"contains -- \"$HOME/.nookat/bin\" $PATH; or set -gx PATH $PATH \"$HOME/.nookat/bin\"\n";

#[derive(Debug)]
pub enum ShellFileChange {
    Write { file: PathBuf, content: Vec<u8> },
    Delete { file: PathBuf },
}

impl ShellFileChange {
    pub fn file(&self) -> &Path {
        match self {
            Self::Write { file, .. } | Self::Delete { file } => file,
        }
    }

    pub fn apply(&self, journal: &mut Journal) -> Result<(), String> {
        match self {
            Self::Write { file, content } => journal.write_file(file, content),
            Self::Delete { file } => journal.remove(file),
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

    changes.extend(fish_change_to_connect(home)?);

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

    changes.extend(fish_change_to_disconnect(home)?);

    Ok(changes)
}

fn fish_change_to_connect(home: &Path) -> Result<Option<ShellFileChange>, String> {
    if !home.join(FISH_FOLDER).is_dir() || fish_file_is_connected(home)? {
        return Ok(None);
    }

    let file = fish_file(home);
    let lines_of_the_user = if file.is_symlink() {
        read_if_present(&file)?.unwrap_or_default()
    } else {
        Vec::new()
    };
    let separator: &[u8] = match lines_of_the_user.last() {
        None | Some(b'\n') => b"",
        Some(_) => b"\n",
    };
    Ok(Some(ShellFileChange::Write {
        file: file_behind_links(&file)?,
        content: [&lines_of_the_user, separator, FISH_FILE_CONTENT].concat(),
    }))
}

fn fish_change_to_disconnect(home: &Path) -> Result<Option<ShellFileChange>, String> {
    let file = fish_file(home);
    let Some(content) = read_if_present(&file)? else {
        return Ok(None);
    };
    if !file.is_symlink() {
        return Ok(Some(ShellFileChange::Delete { file }));
    }

    let disconnected = without_our_fish_line(&content);
    if disconnected == content {
        return Ok(None);
    }
    Ok(Some(ShellFileChange::Write {
        file: file_behind_links(&file)?,
        content: disconnected,
    }))
}

fn without_our_fish_line(content: &[u8]) -> Vec<u8> {
    content
        .split_inclusive(|byte| *byte == b'\n')
        .filter(|line| !is_our_fish_line(line))
        .collect::<Vec<_>>()
        .concat()
}

pub fn connected_files(home: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = zsh_and_bash_files_where(home, has_block_with_path_line)?;
    if fish_file_is_connected(home)? {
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

fn fish_file_is_connected(home: &Path) -> Result<bool, String> {
    let content = read_if_present(&fish_file(home))?.unwrap_or_default();
    Ok(content
        .split_inclusive(|byte| *byte == b'\n')
        .any(is_our_fish_line))
}

fn is_our_fish_line(line: &[u8]) -> bool {
    line.trim_ascii_end() == FISH_FILE_CONTENT.trim_ascii_end()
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
