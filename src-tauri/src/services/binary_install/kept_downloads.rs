use super::ReleaseArtifact;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use tracing::{info, warn};

const FOLDER: &str = ".nookat-downloads";
const READ_BUFFER_BYTES: usize = 64 * 1024;

#[derive(Clone)]
pub struct KeptDownloads {
    folder: PathBuf,
}

impl KeptDownloads {
    pub fn in_folder(parent: &Path) -> Self {
        Self {
            folder: parent.join(FOLDER),
        }
    }

    pub fn path_of(&self, artifact: &ReleaseArtifact) -> PathBuf {
        self.folder.join(artifact.sha256.as_ref())
    }

    pub async fn verified<'a>(
        &self,
        releases: &'a [ReleaseArtifact],
    ) -> Result<Vec<&'a ReleaseArtifact>, String> {
        let kept = self.clone();
        let candidates = releases.to_vec();
        let intact = tokio::task::spawn_blocking(move || {
            kept.remove_files_of_other_releases(&candidates);
            let intact: Vec<bool> = candidates
                .iter()
                .map(|artifact| kept.holds_intact(artifact))
                .collect();
            kept.remove_folder_if_empty();
            intact
        })
        .await
        .map_err(|e| format!("Checking the kept downloads stopped unexpectedly: {}", e))?;

        Ok(releases
            .iter()
            .zip(intact)
            .filter_map(|(artifact, intact)| intact.then_some(artifact))
            .collect())
    }

    pub fn keep(&self, download: &Path, artifact: &ReleaseArtifact) -> Result<(), String> {
        fs::create_dir_all(&self.folder)
            .map_err(|e| format!("Failed to create {:?}: {}", self.folder, e))?;
        let kept = self.path_of(artifact);
        fs::rename(download, &kept).map_err(|e| format!("Failed to keep {:?}: {}", kept, e))
    }

    pub fn remove(&self) {
        remove_or_warn(&self.folder);
    }

    fn remove_files_of_other_releases(&self, releases: &[ReleaseArtifact]) {
        let Ok(entries) = fs::read_dir(&self.folder) else {
            return;
        };
        for entry in entries.flatten() {
            let belongs_to_a_release = releases
                .iter()
                .any(|artifact| entry.file_name() == artifact.sha256.as_ref());
            if !belongs_to_a_release {
                info!("Removing {:?}, no release needs it", entry.path());
                remove_or_warn(&entry.path());
            }
        }
    }

    fn holds_intact(&self, artifact: &ReleaseArtifact) -> bool {
        let path = self.path_of(artifact);
        match sha256_of(&path) {
            Ok(digest) if digest == artifact.sha256 => true,
            Err(e) if e.kind() == ErrorKind::NotFound => false,
            damaged => {
                warn!("Removing the damaged download {:?}: {:?}", path, damaged);
                remove_or_warn(&path);
                false
            }
        }
    }

    fn remove_folder_if_empty(&self) {
        let _ = fs::remove_dir(&self.folder);
    }
}

fn sha256_of(path: &Path) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; READ_BUFFER_BYTES];
    loop {
        match file.read(&mut buffer)? {
            0 => return Ok(hex::encode(hasher.finalize())),
            read => hasher.update(&buffer[..read]),
        }
    }
}

fn remove_or_warn(path: &Path) {
    let removed = fs::symlink_metadata(path).and_then(|metadata| {
        if metadata.is_dir() {
            fs::remove_dir_all(path)
        } else {
            fs::remove_file(path)
        }
    });
    if let Err(e) = removed {
        if e.kind() != ErrorKind::NotFound {
            warn!("Failed to remove {:?}: {}", path, e);
        }
    }
}
