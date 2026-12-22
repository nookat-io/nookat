use std::fs;
use std::io::ErrorKind;
use std::os::unix::fs::symlink;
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

pub fn link_unless_occupied(path: &Path, target: &Path, engine: &Path) -> Result<(), String> {
    match occupant(path, engine)? {
        Occupant::SomethingElse => return Ok(()),
        Occupant::OurLink { target: current } if current == target => return Ok(()),
        Occupant::OurLink { .. } => remove(path)?,
        Occupant::Nothing => {}
    }

    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)
            .map_err(|e| format!("Failed to create {}: {}", folder.display(), e))?;
    }
    symlink(target, path).map_err(|e| format!("Failed to link {}: {}", path.display(), e))
}

pub fn remove_our_link(path: &Path, engine: &Path) -> Result<(), String> {
    match occupant(path, engine)? {
        Occupant::OurLink { .. } => remove(path),
        Occupant::Nothing | Occupant::SomethingElse => Ok(()),
    }
}

fn remove(path: &Path) -> Result<(), String> {
    fs::remove_file(path).map_err(|e| format!("Failed to remove {}: {}", path.display(), e))
}
