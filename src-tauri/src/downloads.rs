use crate::{AdblockState, build_header_map, is_ad_url, validate_proxy_url};
use axum::{Router, extract::Path, http::StatusCode, routing::get};
use reqwest::{Client, Response, StatusCode as UpstreamStatus, header, redirect::Policy};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    io::ErrorKind,
    path::{Path as FsPath, PathBuf},
    sync::{Mutex, OnceLock, atomic::Ordering},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State, ipc::Channel};
use tokio::{fs, io::AsyncWriteExt, net::TcpListener, sync::OnceCell};
use tokio_util::sync::CancellationToken;
use tower_http::services::ServeFile;
use uuid::Uuid;

#[derive(Default)]
pub struct Downloads {
    root: OnceCell<PathBuf>,
    server: OnceCell<String>,
    active: Mutex<HashMap<u32, CancellationToken>>,
}

struct DownloadJob<'a> {
    downloads: &'a Downloads,
    id: u32,
    cancel: CancellationToken,
}

impl Drop for DownloadJob<'_> {
    fn drop(&mut self) {
        self.downloads.active.lock().unwrap().remove(&self.id);
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum VideoFormat {
    Mp4,
    Webm,
}

impl VideoFormat {
    fn filename(self) -> &'static str {
        match self {
            Self::Mp4 => "movie.mp4",
            Self::Webm => "movie.webm",
        }
    }

    fn detect(bytes: &[u8]) -> Result<Self, String> {
        if bytes.get(4..8) == Some(b"ftyp") {
            Ok(Self::Mp4)
        } else if bytes.starts_with(b"\x1a\x45\xdf\xa3")
            && bytes.windows(4).any(|part| part == b"webm")
        {
            Ok(Self::Webm)
        } else {
            Err("The source did not return a supported MP4 or WebM video.".into())
        }
    }
}

#[derive(Deserialize, Serialize)]
pub struct SavedMovie {
    id: u32,
    title: String,
    bytes: u64,
    format: VideoFormat,
}

#[derive(Clone, Serialize)]
pub struct DownloadProgress {
    received: u64,
    total: Option<u64>,
}

impl Downloads {
    async fn root(&self, app: &AppHandle) -> Result<&FsPath, String> {
        self.root
            .get_or_try_init(|| async {
                let root = app
                    .path()
                    .app_local_data_dir()
                    .map_err(storage_error)?
                    .join("offline-movies");
                fs::create_dir_all(&root).await.map_err(storage_error)?;
                let mut entries = fs::read_dir(&root).await.map_err(storage_error)?;
                while let Some(entry) = entries.next_entry().await.map_err(storage_error)? {
                    if entry.file_name().to_string_lossy().ends_with(".part")
                        && entry
                            .metadata()
                            .await
                            .ok()
                            .and_then(|meta| meta.modified().ok())
                            .and_then(|modified| modified.elapsed().ok())
                            .is_some_and(|age| age > Duration::from_secs(24 * 60 * 60))
                    {
                        let _ = fs::remove_dir_all(entry.path()).await;
                    }
                }
                Ok(root)
            })
            .await
            .map(PathBuf::as_path)
    }

    fn reserve(&self, id: u32) -> Result<DownloadJob<'_>, String> {
        let mut active = self.active.lock().unwrap();
        if active.contains_key(&id) {
            return Err("This movie already has an operation in progress.".into());
        }
        let cancel = CancellationToken::new();
        active.insert(id, cancel.clone());
        Ok(DownloadJob {
            downloads: self,
            id,
            cancel,
        })
    }
}

fn storage_error(error: impl std::fmt::Display) -> String {
    format!("Could not access offline storage: {error}")
}

async fn remove_folder(path: &FsPath) -> Result<(), String> {
    match fs::remove_dir_all(path).await {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(storage_error(error)),
        _ => Ok(()),
    }
}

async fn read_movie(root: &FsPath, id: u32) -> Result<SavedMovie, String> {
    let path = root.join(id.to_string());
    let data = fs::read(path.join("movie.json"))
        .await
        .map_err(storage_error)?;
    let movie: SavedMovie = serde_json::from_slice(&data).map_err(storage_error)?;
    let video = fs::metadata(path.join(movie.format.filename()))
        .await
        .map_err(storage_error)?;
    if movie.id != id || !video.is_file() || video.len() != movie.bytes || movie.bytes == 0 {
        return Err("The offline copy is incomplete.".into());
    }
    Ok(movie)
}

#[tauri::command]
pub async fn list_downloads(
    app: AppHandle,
    downloads: State<'_, Downloads>,
) -> Result<Vec<SavedMovie>, String> {
    let root = downloads.root(&app).await?;
    let mut entries = fs::read_dir(root).await.map_err(storage_error)?;
    let mut movies = Vec::new();
    while let Some(entry) = entries.next_entry().await.map_err(storage_error)? {
        if let Ok(id) = entry.file_name().to_string_lossy().parse::<u32>() {
            if let Ok(movie) = read_movie(root, id).await {
                movies.push(movie);
            }
        }
    }
    movies.sort_by_cached_key(|movie| movie.title.to_lowercase());
    Ok(movies)
}

fn download_client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .connect_timeout(Duration::from_secs(20))
            .read_timeout(Duration::from_secs(30))
            .redirect(Policy::limited(5))
            .build()
            .expect("failed to build download client")
    })
}

async fn write_movie(
    mut response: Response,
    staging: &FsPath,
    id: u32,
    title: String,
    on_progress: Channel<DownloadProgress>,
) -> Result<SavedMovie, String> {
    let total = response.content_length();
    let next_chunk =
        |error: reqwest::Error| format!("Download interrupted: {}", error.without_url());
    let mut prefix = Vec::new();
    while prefix.len() < 4096 {
        let Some(chunk) = response.chunk().await.map_err(next_chunk)? else {
            break;
        };
        prefix.extend_from_slice(&chunk);
    }
    let format = VideoFormat::detect(&prefix)?;
    let mut video = fs::File::create(staging.join(format.filename()))
        .await
        .map_err(storage_error)?;
    video.write_all(&prefix).await.map_err(storage_error)?;
    let mut received = prefix.len() as u64;
    let _ = on_progress.send(DownloadProgress { received, total });
    let mut last_update = Instant::now();
    while let Some(chunk) = response.chunk().await.map_err(next_chunk)? {
        video.write_all(&chunk).await.map_err(storage_error)?;
        received += chunk.len() as u64;
        if last_update.elapsed() >= Duration::from_millis(250) {
            let _ = on_progress.send(DownloadProgress { received, total });
            last_update = Instant::now();
        }
    }
    if total.is_some_and(|total| total != received) {
        return Err("Download interrupted before the full movie arrived.".into());
    }
    video.sync_all().await.map_err(storage_error)?;
    let movie = SavedMovie {
        id,
        title,
        bytes: received,
        format,
    };
    let metadata = serde_json::to_vec(&movie).map_err(storage_error)?;
    fs::write(staging.join("movie.json"), metadata)
        .await
        .map_err(storage_error)?;
    Ok(movie)
}

#[tauri::command]
pub async fn download_movie(
    app: AppHandle,
    downloads: State<'_, Downloads>,
    adblock: State<'_, AdblockState>,
    id: u32,
    title: String,
    url: String,
    headers: Option<HashMap<String, String>>,
    on_progress: Channel<DownloadProgress>,
) -> Result<SavedMovie, String> {
    let parsed = validate_proxy_url(&url)?;
    let mut headers = build_header_map(headers)?;
    headers.remove(header::RANGE);
    headers.insert(
        header::ACCEPT_ENCODING,
        header::HeaderValue::from_static("identity"),
    );
    let root = downloads.root(&app).await?;
    let job = downloads.reserve(id)?;
    let _ = on_progress.send(DownloadProgress {
        received: 0,
        total: None,
    });
    let destination = root.join(id.to_string());
    if read_movie(root, id).await.is_ok() {
        return Err("This movie is already downloaded.".into());
    }
    let staging = root.join(format!("{id}-{}.part", Uuid::new_v4().simple()));
    fs::create_dir(&staging).await.map_err(storage_error)?;

    let result = tokio::select! {
        biased;
        _ = job.cancel.cancelled() => Err("Download canceled.".into()),
        result = async {
            let blocked = |url: &str| adblock.enabled.load(Ordering::Relaxed) && is_ad_url(url);
            if blocked(parsed.as_str()) {
                return Err("The source was blocked by the ad blocker.".into());
            }
            let response = download_client().get(parsed).headers(headers).send().await
                .map_err(|error| format!("Could not reach the video source: {}", error.without_url()))?;
            if response.status() != UpstreamStatus::OK || response.headers().contains_key(header::CONTENT_RANGE) {
                return Err(format!("The source did not return a full video (HTTP {}).", response.status()));
            }
            if blocked(response.url().as_str()) {
                return Err("The source was blocked by the ad blocker.".into());
            }
            write_movie(response, &staging, id, title, on_progress).await
        } => result,
    };

    match result {
        Ok(movie) => {
            if let Err(error) = fs::rename(&staging, destination).await {
                let _ = remove_folder(&staging).await;
                return Err(storage_error(error));
            }
            Ok(movie)
        }
        Err(error) => {
            let _ = remove_folder(&staging).await;
            Err(error)
        }
    }
}

#[tauri::command]
pub fn cancel_download(downloads: State<'_, Downloads>, id: u32) {
    if let Some(cancel) = downloads.active.lock().unwrap().get(&id) {
        cancel.cancel();
    }
}

async fn start_media_server(root: PathBuf) -> Result<String, String> {
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(storage_error)?;
    let port = listener.local_addr().map_err(storage_error)?.port();
    let token = Uuid::new_v4().simple().to_string();
    let router = Router::new().route(
        &format!("/{token}/{{id}}/{{filename}}"),
        get(
            move |Path((id, filename)): Path<(u32, String)>, request: axum::extract::Request| {
                let root = root.clone();
                async move {
                    let movie = read_movie(&root, id)
                        .await
                        .map_err(|_| StatusCode::NOT_FOUND)?;
                    if filename != movie.format.filename() {
                        return Err(StatusCode::NOT_FOUND);
                    }
                    let path = root.join(id.to_string()).join(movie.format.filename());
                    ServeFile::new(path)
                        .try_call(request)
                        .await
                        .map_err(|_| StatusCode::NOT_FOUND)
                }
            },
        ),
    );
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    Ok(format!("http://127.0.0.1:{port}/{token}"))
}

#[tauri::command]
pub async fn offline_movie_url(
    app: AppHandle,
    downloads: State<'_, Downloads>,
    id: u32,
) -> Result<String, String> {
    let root = downloads.root(&app).await?;
    let movie = read_movie(root, id).await?;
    let server = downloads
        .server
        .get_or_try_init(|| start_media_server(root.to_owned()))
        .await?;
    Ok(format!("{server}/{id}/{}", movie.format.filename()))
}

#[tauri::command]
pub async fn remove_download(
    app: AppHandle,
    downloads: State<'_, Downloads>,
    id: u32,
) -> Result<(), String> {
    let root = downloads.root(&app).await?;
    let _job = downloads.reserve(id)?;
    remove_folder(&root.join(id.to_string())).await
}
