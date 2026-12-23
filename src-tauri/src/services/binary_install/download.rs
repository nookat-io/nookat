use super::ReleaseArtifact;
use reqwest::StatusCode;
use sha2::{Digest, Sha256};
use std::error::Error;
use std::path::Path;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tracing::warn;

const DOWNLOAD_ATTEMPTS: u32 = 3;
const RETRY_BACKOFF: Duration = Duration::from_secs(2);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
const READ_TIMEOUT: Duration = Duration::from_secs(60);

enum DownloadFailure {
    Connection(String),
    ServerProblem(String),
    Fatal(String),
}

#[derive(Clone)]
pub struct Downloader {
    client: reqwest::Client,
    attempts: u32,
    retry_backoff: Duration,
}

impl Downloader {
    pub fn new() -> Result<Self, String> {
        Self::with_retry_backoff(RETRY_BACKOFF)
    }

    pub fn with_retry_backoff(retry_backoff: Duration) -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .user_agent(concat!("Nookat/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(CONNECT_TIMEOUT)
            .read_timeout(READ_TIMEOUT)
            .build()
            .map_err(|e| format!("Failed to create HTTP client: {}", e))?;

        Ok(Downloader {
            client,
            attempts: DOWNLOAD_ATTEMPTS,
            retry_backoff,
        })
    }

    pub async fn download_verified(
        &self,
        artifact: &ReleaseArtifact,
        destination: &Path,
        on_progress: &mut impl FnMut(u64, u64),
    ) -> Result<(), String> {
        let mut attempt = 1;
        let mut only_the_connection_failed = true;
        let digest = loop {
            let cause = match self.download_once(artifact, destination, on_progress).await {
                Ok(digest) => break digest,
                Err(DownloadFailure::Fatal(e)) => return Err(e),
                Err(DownloadFailure::Connection(e)) => e,
                Err(DownloadFailure::ServerProblem(e)) => {
                    only_the_connection_failed = false;
                    e
                }
            };
            warn!(
                "Download of {} failed on attempt {} of {}: {}",
                artifact.url, attempt, self.attempts, cause
            );

            if attempt >= self.attempts {
                return Err(if only_the_connection_failed {
                    format!(
                        "{} {} could not be downloaded after {} attempts. Check the internet connection and try again.",
                        artifact.name, artifact.version, self.attempts
                    )
                } else {
                    format!(
                        "Failed to download {} {} after {} attempts: {}",
                        artifact.name, artifact.version, self.attempts, cause
                    )
                });
            }
            tokio::time::sleep(self.retry_backoff * attempt).await;
            attempt += 1;
        };

        verify_sha256(artifact, &digest)
    }

    async fn download_once(
        &self,
        artifact: &ReleaseArtifact,
        destination: &Path,
        on_progress: &mut impl FnMut(u64, u64),
    ) -> Result<String, DownloadFailure> {
        let mut response = self
            .client
            .get(artifact.url.as_ref())
            .send()
            .await
            .map_err(connection_failure)?;

        let status = response.status();
        if !status.is_success() {
            let message = format!("{} answered HTTP {}", artifact.url, status);
            return Err(if is_retryable_status(status) {
                DownloadFailure::ServerProblem(message)
            } else {
                DownloadFailure::Fatal(message)
            });
        }

        let total = response.content_length().unwrap_or(artifact.download_bytes);
        let write_failure = |e: std::io::Error| {
            DownloadFailure::Fatal(format!("Failed to write {:?}: {}", destination, e))
        };
        let mut file = tokio::fs::File::create(destination)
            .await
            .map_err(write_failure)?;
        let mut hasher = Sha256::new();
        let mut received = 0u64;

        while let Some(chunk) = response.chunk().await.map_err(connection_failure)? {
            file.write_all(&chunk).await.map_err(write_failure)?;
            hasher.update(&chunk);
            received += chunk.len() as u64;
            on_progress(received, total.max(received));
        }

        file.flush().await.map_err(write_failure)?;

        Ok(hex::encode(hasher.finalize()))
    }
}

fn connection_failure(error: reqwest::Error) -> DownloadFailure {
    let causes = std::iter::successors(Some(&error as &dyn Error), |&cause| cause.source());
    DownloadFailure::Connection(
        causes
            .map(ToString::to_string)
            .collect::<Vec<_>>()
            .join(": "),
    )
}

pub fn verify_sha256(artifact: &ReleaseArtifact, actual_sha256: &str) -> Result<(), String> {
    if actual_sha256 == artifact.sha256 {
        return Ok(());
    }

    Err(format!(
        "{} {} from {} does not match its pinned SHA-256 digest (expected {}, got {}), so nothing was installed",
        artifact.name, artifact.version, artifact.url, artifact.sha256, actual_sha256
    ))
}

fn is_retryable_status(status: StatusCode) -> bool {
    status.is_server_error()
        || status == StatusCode::REQUEST_TIMEOUT
        || status == StatusCode::TOO_MANY_REQUESTS
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::binary_install::test_fixtures::FileServer;
    use crate::services::binary_install::ArtifactLayout;
    use std::borrow::Cow;

    const ABC_SHA256: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    fn artifact(sha256: &str) -> ReleaseArtifact {
        ReleaseArtifact {
            name: "Colima",
            version: "0.10.3",
            url: Cow::Borrowed("https://example.invalid/colima"),
            sha256: Cow::Owned(sha256.to_string()),
            download_bytes: 1,
            unpacked_bytes: 1,
            layout: ArtifactLayout::Executable {
                install_as: "colima",
            },
            check_command: "colima",
        }
    }

    #[tokio::test]
    async fn digests_the_download_as_the_lowercase_hex_that_releases_pin() {
        let server = FileServer::default();
        server.serve("/colima", b"abc".to_vec());
        let base_url = server.start().await;
        let destination = tempfile::tempdir().unwrap();
        let artifact = ReleaseArtifact {
            url: Cow::Owned(format!("{base_url}/colima")),
            ..artifact(ABC_SHA256)
        };

        let result = Downloader::new()
            .unwrap()
            .download_verified(
                &artifact,
                &destination.path().join("colima"),
                &mut |_, _| {},
            )
            .await;

        assert_eq!(result, Ok(()));
    }

    const NO_CONNECTION: &str = "Colima 0.10.3 could not be downloaded after 3 attempts. Check the internet connection and try again.";

    async fn error_of_downloading(url: String) -> String {
        let destination = tempfile::tempdir().unwrap();
        let artifact = ReleaseArtifact {
            url: Cow::Owned(url),
            ..artifact(ABC_SHA256)
        };

        Downloader::with_retry_backoff(Duration::from_millis(1))
            .unwrap()
            .download_verified(
                &artifact,
                &destination.path().join("colima"),
                &mut |_, _| {},
            )
            .await
            .expect_err("must fail")
    }

    #[tokio::test]
    async fn a_download_without_a_connection_says_to_check_it_and_names_the_program() {
        let unused_port = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };

        assert_eq!(
            error_of_downloading(format!("http://127.0.0.1:{unused_port}/colima")).await,
            NO_CONNECTION
        );
    }

    #[tokio::test]
    async fn a_download_that_breaks_off_every_time_says_to_check_the_connection() {
        let server = FileServer::default();
        server.serve("/colima", b"abc".to_vec());
        server.break_off("/colima");
        let base_url = server.start().await;

        assert_eq!(
            error_of_downloading(format!("{base_url}/colima")).await,
            NO_CONNECTION
        );
        assert_eq!(server.requests(), ["/colima"; 3]);
    }

    #[tokio::test]
    async fn a_download_the_server_refused_once_does_not_only_blame_the_connection() {
        let server = FileServer::default();
        server.serve("/colima", b"abc".to_vec());
        server.fail_first_requests("/colima", 1);
        server.break_off("/colima");
        let base_url = server.start().await;

        let error = error_of_downloading(format!("{base_url}/colima")).await;

        assert!(
            error.starts_with("Failed to download Colima 0.10.3 after 3 attempts: "),
            "{error}"
        );
    }

    #[test]
    fn accepts_a_download_with_the_pinned_digest() {
        assert_eq!(verify_sha256(&artifact("abc"), "abc"), Ok(()));
    }

    #[test]
    fn rejects_a_download_with_another_digest_and_names_both() {
        let error = verify_sha256(&artifact("abc"), "def").expect_err("must fail");

        assert!(error.contains("expected abc, got def"), "{error}");
        assert!(error.contains("nothing was installed"), "{error}");
    }

    #[test]
    fn retries_server_errors_and_rate_limits_but_not_missing_files() {
        assert!(is_retryable_status(StatusCode::BAD_GATEWAY));
        assert!(is_retryable_status(StatusCode::TOO_MANY_REQUESTS));
        assert!(!is_retryable_status(StatusCode::NOT_FOUND));
        assert!(!is_retryable_status(StatusCode::FORBIDDEN));
    }
}
