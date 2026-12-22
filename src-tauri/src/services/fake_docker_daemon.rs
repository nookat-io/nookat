use bollard::Docker;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixListener;

pub type RecordedRequests = Arc<Mutex<Vec<String>>>;

const API_VERSION: &str = "1.54";
const ANSWER_TIMEOUT: Duration = Duration::from_secs(5);

pub fn http_response(status: &str, content_type: &str, body: &str) -> String {
    format!(
        "HTTP/1.1 {status}\r\nApi-Version: {API_VERSION}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}

pub fn chunked_http_response(content_type: &str, chunks: &[&str]) -> String {
    let body: String = chunks
        .iter()
        .map(|chunk| format!("{:x}\r\n{chunk}\r\n", chunk.len()))
        .collect();
    format!(
        "HTTP/1.1 200 OK\r\nApi-Version: {API_VERSION}\r\nContent-Type: {content_type}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n{body}0\r\n\r\n"
    )
}

pub fn connect(socket: &Path) -> Docker {
    Docker::connect_with_host(&format!("unix://{}", socket.display()))
        .unwrap()
        .with_timeout(ANSWER_TIMEOUT)
}

pub fn serve_daemon<Respond>(socket: &Path, respond: Respond) -> RecordedRequests
where
    Respond: Fn(&str) -> String + Send + Sync + 'static,
{
    let listener = UnixListener::bind(socket).unwrap();
    let respond = Arc::new(respond);
    let requests = RecordedRequests::default();
    let recorded = requests.clone();
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let respond = respond.clone();
            let recorded = recorded.clone();
            tokio::spawn(async move {
                let mut request = vec![0u8; 4096];
                let read = stream.read(&mut request).await.unwrap_or(0);
                let request = String::from_utf8_lossy(&request[..read]).to_string();
                let response =
                    refusal_of_a_newer_api_version(&request).unwrap_or_else(|| respond(&request));
                recorded.lock().unwrap().push(request);
                let _ = stream.write_all(response.as_bytes()).await;
                let _ = stream.shutdown().await;
            });
        }
    });
    requests
}

pub fn request_lines(requests: &RecordedRequests) -> Vec<String> {
    requests
        .lock()
        .unwrap()
        .iter()
        .filter_map(|request| request.lines().next().map(str::to_string))
        .collect()
}

fn refusal_of_a_newer_api_version(request: &str) -> Option<String> {
    let path = request.split_whitespace().nth(1)?;
    let requested = path.strip_prefix("/v")?.split('/').next()?;

    (api_version(requested)? > api_version(API_VERSION)?).then(|| {
        http_response(
            "400 Bad Request",
            "application/json",
            &format!(
                r#"{{"message":"client version {requested} is too new. Maximum supported API version is {API_VERSION}"}}"#
            ),
        )
    })
}

fn api_version(version: &str) -> Option<(u32, u32)> {
    let (major, minor) = version.split_once('.')?;
    Some((major.parse().ok()?, minor.parse().ok()?))
}
