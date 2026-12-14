use super::{Downloads, storage_error};
use axum::{
    Router,
    extract::{Path, Request},
    http::{HeaderValue, StatusCode, header},
    routing::get,
};
use tauri::{AppHandle, Manager};
use tokio::net::TcpListener;
use tower_http::services::ServeFile;
use uuid::Uuid;

/// Serves finished downloads to the app's <video> element on a random loopback port behind a secret token.
pub async fn start(app: AppHandle) -> Result<String, String> {
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(storage_error)?;
    let port = listener.local_addr().map_err(storage_error)?.port();
    let token = Uuid::new_v4().simple().to_string();
    let router = Router::new().route(
        &format!("/{token}/{{key}}/{{index}}"),
        get(move |Path((key, index)): Path<(String, usize)>, request: Request| {
            let app = app.clone();
            async move {
                let entry = app.state::<Downloads>().entry(&key).ok_or(StatusCode::NOT_FOUND)?;
                let path = match index {
                    0 => entry.file,
                    n => entry.subtitle_files.get(n - 1).cloned(),
                }
                .ok_or(StatusCode::NOT_FOUND)?;
                let mut response = ServeFile::new(path)
                    .try_call(request)
                    .await
                    .map_err(|_| StatusCode::NOT_FOUND)?;
                // Subtitles are fetched with fetch() from the app origin.
                response
                    .headers_mut()
                    .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
                Ok::<_, StatusCode>(response)
            }
        }),
    );
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    Ok(format!("http://127.0.0.1:{port}/{token}"))
}
