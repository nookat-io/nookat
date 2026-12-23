mod download;
mod installer;
mod kept_downloads;
mod plan;
mod progress;
mod releases;
#[cfg(test)]
mod test_fixtures;
mod unpack;

#[cfg(target_os = "macos")]
pub use self::{plan::*, progress::*};
pub use download::*;
pub use installer::*;
use kept_downloads::KeptDownloads;
pub use releases::*;
pub use unpack::*;
