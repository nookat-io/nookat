use crate::entities::EndpointFailure;
use bollard::Docker;
use std::error::Error;
use std::io;
use std::time::Duration;

pub async fn connect_to(
    endpoint: &str,
    answer_timeout: Duration,
) -> Result<Docker, EndpointFailure> {
    let docker = Docker::connect_with_host(endpoint).map_err(|e| failure_of(&e))?;

    match tokio::time::timeout(answer_timeout, docker.ping()).await {
        Err(_) => Err(EndpointFailure::NoAnswer),
        Ok(Err(e)) => Err(failure_of(&e)),
        Ok(Ok(_)) => Ok(docker),
    }
}

pub async fn answers(docker: &Docker, answer_timeout: Duration) -> bool {
    matches!(
        tokio::time::timeout(answer_timeout, docker.ping()).await,
        Ok(Ok(_))
    )
}

fn failure_of(error: &bollard::errors::Error) -> EndpointFailure {
    match error {
        bollard::errors::Error::SocketNotFoundError(_) => EndpointFailure::NothingThere,
        bollard::errors::Error::RequestTimeoutError => EndpointFailure::NoAnswer,
        error => failure_of_io(error),
    }
}

fn failure_of_io(error: &(dyn Error + 'static)) -> EndpointFailure {
    let io_error_kind = causes(error)
        .find_map(|cause| cause.downcast_ref::<io::Error>())
        .map(io::Error::kind);

    match io_error_kind {
        Some(io::ErrorKind::NotFound) => EndpointFailure::NothingThere,
        Some(io::ErrorKind::ConnectionRefused) => EndpointFailure::Refused,
        Some(io::ErrorKind::PermissionDenied) => EndpointFailure::PermissionDenied,
        Some(io::ErrorKind::TimedOut) => EndpointFailure::NoAnswer,
        _ => EndpointFailure::Failed {
            error: causes(error).last().unwrap_or(error).to_string(),
        },
    }
}

fn causes<'a>(error: &'a (dyn Error + 'static)) -> impl Iterator<Item = &'a (dyn Error + 'static)> {
    std::iter::successors(Some(error), |&cause| cause.source())
}

#[cfg(test)]
mod tests {
    use super::connect_to;
    use crate::entities::EndpointFailure;
    use crate::services::engine::ANSWER_TIMEOUT;

    #[tokio::test]
    async fn a_closed_tcp_port_refuses_the_connection() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("free port");
        let port = listener.local_addr().expect("bound address").port();
        drop(listener);

        let failure = connect_to(&format!("tcp://127.0.0.1:{port}"), ANSWER_TIMEOUT)
            .await
            .expect_err("nothing listens on the port");

        assert_eq!(failure, EndpointFailure::Refused);
    }

    #[cfg(unix)]
    mod unix_sockets {
        use super::{connect_to, EndpointFailure, ANSWER_TIMEOUT};
        use std::os::unix::fs::PermissionsExt;
        use std::os::unix::net::UnixListener;
        use std::path::Path;
        use std::time::Duration;

        const SHORT_ANSWER_TIMEOUT: Duration = Duration::from_millis(300);

        fn endpoint(socket: &Path) -> String {
            format!("unix://{}", socket.display())
        }

        #[tokio::test]
        async fn a_missing_socket_means_nothing_is_there() {
            let dir = tempfile::tempdir().expect("temp dir");

            let failure = connect_to(&endpoint(&dir.path().join("docker.sock")), ANSWER_TIMEOUT)
                .await
                .expect_err("no socket file");

            assert_eq!(failure, EndpointFailure::NothingThere);
        }

        #[tokio::test]
        async fn a_socket_left_behind_by_a_stopped_engine_refuses_the_connection() {
            let dir = tempfile::tempdir().expect("temp dir");
            let socket = dir.path().join("docker.sock");
            drop(UnixListener::bind(&socket).expect("bindable socket"));

            let failure = connect_to(&endpoint(&socket), ANSWER_TIMEOUT)
                .await
                .expect_err("nothing listens on the socket");

            assert_eq!(failure, EndpointFailure::Refused);
        }

        #[tokio::test]
        async fn a_socket_the_user_may_not_open_is_a_permission_problem() {
            let dir = tempfile::tempdir().expect("temp dir");
            let socket = dir.path().join("docker.sock");
            let _listener = UnixListener::bind(&socket).expect("bindable socket");
            std::fs::set_permissions(&socket, std::fs::Permissions::from_mode(0o000))
                .expect("socket permissions");

            let failure = connect_to(&endpoint(&socket), ANSWER_TIMEOUT)
                .await
                .expect_err("the socket is not writable");

            assert_eq!(failure, EndpointFailure::PermissionDenied);
        }

        #[tokio::test]
        async fn connects_to_an_engine_that_answers_the_ping() {
            let dir = tempfile::tempdir().expect("temp dir");
            let socket = dir.path().join("docker.sock");
            crate::services::fake_docker_daemon::serve_daemon(&socket, |_| {
                crate::services::fake_docker_daemon::http_response("200 OK", "text/plain", "OK")
            });

            assert!(connect_to(&endpoint(&socket), ANSWER_TIMEOUT).await.is_ok());
        }

        #[tokio::test]
        async fn an_engine_that_answers_with_an_error_reports_that_error() {
            let dir = tempfile::tempdir().expect("temp dir");
            let socket = dir.path().join("docker.sock");
            crate::services::fake_docker_daemon::serve_daemon(&socket, |_| {
                crate::services::fake_docker_daemon::http_response(
                    "500 Internal Server Error",
                    "application/json",
                    r#"{"message":"the daemon is starting"}"#,
                )
            });

            let failure = connect_to(&endpoint(&socket), ANSWER_TIMEOUT)
                .await
                .expect_err("the daemon answers with an error");

            assert!(
                matches!(&failure, EndpointFailure::Failed { error } if error.contains("the daemon is starting")),
                "{failure:?}"
            );
        }

        #[tokio::test]
        async fn an_engine_that_accepts_but_never_answers_has_no_answer() {
            let dir = tempfile::tempdir().expect("temp dir");
            let socket = dir.path().join("docker.sock");
            let _listener = tokio::net::UnixListener::bind(&socket).expect("bindable socket");

            let failure = connect_to(&endpoint(&socket), SHORT_ANSWER_TIMEOUT)
                .await
                .expect_err("the listener never answers");

            assert_eq!(failure, EndpointFailure::NoAnswer);
        }
    }
}
