use super::journal::Journal;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

#[derive(Debug, PartialEq)]
pub enum Occupant {
    Nothing,
    OurLink { target: PathBuf },
    SomethingElse,
}

pub fn occupant(path: &Path, engine: &Path) -> Result<Occupant, String> {
    let describe = |e| format!("Failed to read {}: {}", path.display(), e);
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_symlink() => {
            let target = fs::read_link(path).map_err(describe)?;
            Ok(if target.starts_with(engine) {
                Occupant::OurLink { target }
            } else {
                Occupant::SomethingElse
            })
        }
        Ok(_) => Ok(Occupant::SomethingElse),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Occupant::Nothing),
        Err(e) => Err(describe(e)),
    }
}

pub fn link_unless_occupied(
    journal: &mut Journal,
    path: &Path,
    target: &Path,
    engine: &Path,
) -> Result<(), String> {
    match occupant(path, engine)? {
        Occupant::SomethingElse => return Ok(()),
        Occupant::OurLink { target: current } if current == target => return Ok(()),
        Occupant::OurLink { .. } => journal.remove(path)?,
        Occupant::Nothing => {}
    }
    journal.create_link(path, target)
}

pub fn remove_our_link(journal: &mut Journal, path: &Path, engine: &Path) -> Result<(), String> {
    match occupant(path, engine)? {
        Occupant::OurLink { .. } => journal.remove(path),
        Occupant::Nothing | Occupant::SomethingElse => Ok(()),
    }
}
