mod dash;
mod hls;
mod job;
mod server;

use crate::{is_ad_url, validate_proxy_url};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, hash_map},
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{OnceCell, Semaphore};
use tokio_util::sync::CancellationToken;
use url::Url;

const INDEX_FILE: &str = "downloads.json";
const MAX_ACTIVE: usize = 2;
const MAX_SUBTITLES: usize = 8;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StreamKind {
    Hls,
    Dash,
    File,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Queued,
    Downloading,
    Converting,
    Paused,
    Failed,
    Complete,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    key: String,
    title: String,
    file_name: String,
    media_type: String,
    tmdb_id: u32,
    season: Option<u32>,
    episode: Option<u32>,
    kind: StreamKind,
    url: String,
    audio: Option<String>,
    quality: Option<String>,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    subtitles: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    #[serde(flatten)]
    request: DownloadRequest,
    status: Status,
    done: u64,
    total: u64,
    bytes: u64,
    file: Option<PathBuf>,
    #[serde(default)]
    subtitle_files: Vec<PathBuf>,
    error: Option<String>,
    added: u64,
}

#[derive(Default, Serialize, Deserialize)]
struct Index {
    folder: Option<PathBuf>,
    entries: Vec<Entry>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent<'a> {
    key: &'a str,
    done: u64,
    total: u64,
    bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderInfo {
    path: PathBuf,
    custom: bool,
}

#[derive(Serialize)]
pub struct OfflineMedia {
    video: String,
    subtitles: Vec<String>,
}

pub struct Downloads {
    data_dir: PathBuf,
    default_folder: PathBuf,
    index: Mutex<Index>,
    active: Mutex<HashMap<String, CancellationToken>>,
    slots: Semaphore,
    server: OnceCell<String>,
}

fn storage_error(error: impl std::fmt::Display) -> String {
    format!("Could not access download storage: {error}")
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn validate_key(key: &str) -> Result<(), String> {
    let valid = (1..=64).contains(&key.len())
        && key.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if valid { Ok(()) } else { Err("Invalid download id.".into()) }
}

/// Classifies a URL loaded by the player WebView: "hls", "file" or "subtitle".
/// Lowercased path of a remote, non-ad URL the player could have loaded media from.
fn capturable_path(raw: &str) -> Option<String> {
    let url = Url::parse(raw).ok()?;
    let host = url.host_str()?;
    if !matches!(url.scheme(), "http" | "https")
        || matches!(host, "localhost" | "127.0.0.1" | "tauri.localhost" | "ipc.localhost")
        || is_ad_url(raw)
    {
        return None;
    }
    Some(url.path().to_ascii_lowercase())
}

pub fn capture_kind(raw: &str) -> Option<&'static str> {
    let path = capturable_path(raw)?;
    let lower = raw.to_ascii_lowercase();
    if path.ends_with(".m3u8") || path.ends_with(".m3u") || lower.contains(".m3u8") || lower.contains("mpegurl") {
        Some("hls")
    } else if path.ends_with(".mpd") {
        Some("dash")
    } else if [".mp4", ".m4v", ".mov", ".webm", ".mkv"].iter().any(|ext| path.ends_with(ext)) {
        Some("file")
    } else if path.ends_with(".vtt") || path.ends_with(".srt") {
        Some("subtitle")
    } else {
        None
    }
}

/// Classifies a response by its Content-Type, for streams served from URLs without a media extension.
pub fn capture_kind_from_type(raw: &str, content_type: &str) -> Option<&'static str> {
    let path = capturable_path(raw)?;
    // Segments of a playlist are not standalone downloads.
    if [".ts", ".m4s", ".aac"].iter().any(|ext| path.ends_with(ext)) {
        return None;
    }
    let mime = content_type.split(';').next()?.trim().to_ascii_lowercase();
    match mime.as_str() {
        "application/vnd.apple.mpegurl" | "application/x-mpegurl" | "audio/mpegurl" | "audio/x-mpegurl" => Some("hls"),
        "application/dash+xml" => Some("dash"),
        "video/mp4" | "video/webm" | "video/x-matroska" | "video/quicktime" => Some("file"),
        "text/vtt" | "application/x-subrip" => Some("subtitle"),
        _ => None,
    }
}

/// True when a response is part of a video actually playing (segments, media bytes, custom manifests),
/// even if it is not something we can save. Lets the UI tell "not playing yet" from "unsupported server".
pub fn is_playback_traffic(raw: &str, content_type: &str) -> bool {
    let Some(path) = capturable_path(raw) else { return false };
    let mime = content_type.trim().to_ascii_lowercase();
    [".ts", ".m4s", ".aac", ".m4a", ".m4v", ".vfm"].iter().any(|ext| path.ends_with(ext))
        || mime.starts_with("video/")
        || mime.starts_with("audio/")
}

fn default_folder(app: &AppHandle) -> Result<PathBuf, String> {
    #[cfg(target_os = "android")]
    {
        // Public Download/ is writable without permissions on Android 11+; older versions fall back below.
        let public = PathBuf::from("/storage/emulated/0/Download/Moviebai");
        let probe = public.join(".moviebai-write-test");
        if std::fs::create_dir_all(&public).is_ok() && std::fs::write(&probe, b"").is_ok() {
            let _ = std::fs::remove_file(probe);
            return Ok(public);
        }
    }
    Ok(app.path().download_dir().map_err(storage_error)?.join("Moviebai"))
}

/// Adds movies saved by the previous single-file downloader so they stay playable.
fn import_legacy(root: &std::path::Path, index: &mut Index) {
    #[derive(Deserialize)]
    struct Legacy {
        id: u32,
        title: String,
        bytes: u64,
        format: String,
    }
    let Ok(dirs) = std::fs::read_dir(root) else { return };
    for dir in dirs.flatten().map(|entry| entry.path()) {
        let Some(movie) = std::fs::read(dir.join("movie.json"))
            .ok()
            .and_then(|data| serde_json::from_slice::<Legacy>(&data).ok())
        else {
            continue;
        };
        let key = format!("movie-{}", movie.id);
        if index.entries.iter().any(|entry| entry.request.key == key) {
            continue;
        }
        index.entries.push(Entry {
            request: DownloadRequest {
                key,
                file_name: movie.title.clone(),
                title: movie.title,
                media_type: "movie".into(),
                tmdb_id: movie.id,
                season: None,
                episode: None,
                kind: StreamKind::File,
                url: String::new(),
                audio: None,
                quality: None,
                headers: HashMap::new(),
                subtitles: Vec::new(),
            },
            status: Status::Complete,
            done: movie.bytes,
            total: movie.bytes,
            bytes: movie.bytes,
            file: Some(dir.join(format!("movie.{}", movie.format))),
            subtitle_files: Vec::new(),
            error: None,
            added: 0,
        });
    }
}

impl Downloads {
    pub fn load(app: &AppHandle) -> Result<Self, String> {
        let data_dir = app.path().app_local_data_dir().map_err(storage_error)?;
        std::fs::create_dir_all(&data_dir).map_err(storage_error)?;
        let index_path = data_dir.join(INDEX_FILE);
        let mut index = match std::fs::read(&index_path) {
            Ok(data) => serde_json::from_slice(&data).unwrap_or_else(|_| {
                // Keep the unreadable list for recovery instead of silently overwriting it.
                let _ = std::fs::copy(&index_path, index_path.with_extension("json.bak"));
                Index::default()
            }),
            Err(_) => Index::default(),
        };
        for entry in &mut index.entries {
            let interrupted = matches!(entry.status, Status::Queued | Status::Downloading)
                || (entry.status == Status::Converting && !cfg!(target_os = "android"));
            if interrupted {
                entry.status = Status::Paused;
            }
        }
        import_legacy(&data_dir.join("offline-movies"), &mut index);
        Ok(Self {
            default_folder: default_folder(app)?,
            data_dir,
            index: Mutex::new(index),
            active: Mutex::default(),
            slots: Semaphore::new(MAX_ACTIVE),
            server: OnceCell::new(),
        })
    }

    fn save(&self, index: &Index) -> Result<(), String> {
        let path = self.data_dir.join(INDEX_FILE);
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(index).map_err(storage_error)?)
            .map_err(storage_error)?;
        std::fs::rename(tmp, path).map_err(storage_error)
    }

    fn entry(&self, key: &str) -> Option<Entry> {
        let index = self.index.lock().unwrap();
        index.entries.iter().find(|entry| entry.request.key == key).cloned()
    }

    fn update(&self, app: &AppHandle, key: &str, change: impl FnOnce(&mut Entry)) -> Result<Entry, String> {
        let mut index = self.index.lock().unwrap();
        let entry = index
            .entries
            .iter_mut()
            .find(|entry| entry.request.key == key)
            .ok_or("This download no longer exists.")?;
        change(entry);
        let entry = entry.clone();
        self.save(&index)?;
        drop(index);
        let _ = app.emit("download-updated", &entry);
        Ok(entry)
    }

    fn progress(&self, app: &AppHandle, key: &str, done: u64, total: u64, bytes: u64) {
        if let Some(entry) = self.index.lock().unwrap().entries.iter_mut().find(|e| e.request.key == key) {
            (entry.done, entry.total, entry.bytes) = (done, total, bytes);
        }
        let _ = app.emit("download-progress", ProgressEvent { key, done, total, bytes });
        #[cfg(desktop)]
        crate::tray::refresh(app);
    }

    /// True while any download is queued, running or converting.
    pub fn is_busy(&self) -> bool {
        !self.active.lock().unwrap().is_empty()
    }

    /// One-line summary for the tray tooltip.
    pub fn tray_status(&self) -> String {
        let active: Vec<String> = self.active.lock().unwrap().keys().cloned().collect();
        if active.is_empty() {
            return "Moviebai: downloads finished".into();
        }
        let index = self.index.lock().unwrap();
        let current = index
            .entries
            .iter()
            .find(|entry| entry.status == Status::Downloading && active.contains(&entry.request.key));
        let detail = current
            .map(|entry| {
                // Windows cuts tooltips at 127 characters.
                let title: String = entry.request.title.chars().take(60).collect();
                match (entry.done * 100).checked_div(entry.total) {
                    Some(percent) => format!("\n{title}: {percent}%"),
                    None => format!("\n{title}"),
                }
            })
            .unwrap_or_default();
        format!("Moviebai: {} downloading{detail}", active.len())
    }

    fn folder(&self) -> PathBuf {
        let index = self.index.lock().unwrap();
        index.folder.clone().unwrap_or_else(|| self.default_folder.clone())
    }

    fn folder_info(&self) -> FolderInfo {
        let custom = self.index.lock().unwrap().folder.is_some();
        FolderInfo { path: self.folder(), custom }
    }

    fn staging(&self, key: &str) -> PathBuf {
        self.data_dir.join("partial").join(key)
    }

    fn spawn(&self, app: &AppHandle, key: String) -> Result<(), String> {
        let cancel = CancellationToken::new();
        match self.active.lock().unwrap().entry(key.clone()) {
            hash_map::Entry::Occupied(_) => return Err("This title is already downloading.".into()),
            hash_map::Entry::Vacant(slot) => {
                slot.insert(cancel.clone());
            }
        }
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let downloads = app.state::<Downloads>();
            let result = tokio::select! {
                biased;
                _ = cancel.cancelled() => Err(String::new()),
                result = job::run(&app, &key) => result,
            };
            downloads.active.lock().unwrap().remove(&key);
            #[cfg(desktop)]
            crate::tray::refresh(&app);
            match result {
                Ok(()) => {}
                Err(_) if downloads.entry(&key).is_none() => {
                    let _ = tokio::fs::remove_dir_all(downloads.staging(&key)).await;
                }
                Err(_) if cancel.is_cancelled() => {}
                Err(error) => {
                    let _ = downloads.update(&app, &key, |entry| {
                        entry.status = Status::Failed;
                        entry.error = Some(error);
                    });
                }
            }
        });
        Ok(())
    }
}

#[tauri::command]
pub fn list_downloads(downloads: State<'_, Downloads>) -> Vec<Entry> {
    downloads.index.lock().unwrap().entries.clone()
}

#[tauri::command]
pub fn download_folder(downloads: State<'_, Downloads>) -> FolderInfo {
    downloads.folder_info()
}

#[tauri::command]
pub fn set_download_folder(downloads: State<'_, Downloads>, path: Option<PathBuf>) -> Result<FolderInfo, String> {
    if path.as_ref().is_some_and(|path| !path.is_absolute() || !path.is_dir()) {
        return Err("Choose an existing folder.".into());
    }
    let mut index = downloads.index.lock().unwrap();
    index.folder = path;
    downloads.save(&index)?;
    drop(index);
    Ok(downloads.folder_info())
}

#[tauri::command]
pub async fn probe_stream(url: String, headers: Option<HashMap<String, String>>) -> Result<job::Probe, String> {
    job::probe(&url, &headers.unwrap_or_default()).await
}

#[tauri::command]
pub fn start_download(app: AppHandle, downloads: State<'_, Downloads>, mut request: DownloadRequest) -> Result<Entry, String> {
    validate_key(&request.key)?;
    validate_proxy_url(&request.url)?;
    if let Some(audio) = &request.audio {
        validate_proxy_url(audio)?;
    }
    if is_ad_url(&request.url) {
        return Err("The source was blocked by the ad blocker.".into());
    }
    #[cfg(target_os = "android")]
    if request.audio.is_some() {
        return Err("This quality has a separate audio track, which Android cannot merge yet. Pick another quality.".into());
    }
    request.subtitles.retain(|url| validate_proxy_url(url).is_ok());
    request.subtitles.truncate(MAX_SUBTITLES);
    if downloads.active.lock().unwrap().contains_key(&request.key) {
        return Err("This title is already downloading.".into());
    }
    let key = request.key.clone();
    let entry = {
        let mut index = downloads.index.lock().unwrap();
        let entry = match index.entries.iter_mut().find(|entry| entry.request.key == key) {
            Some(entry) if entry.status == Status::Converting => return Err("This title is still being saved.".into()),
            Some(entry) if entry.status == Status::Complete && entry.file.as_ref().is_some_and(|f| f.is_file()) => {
                return Err("This title is already downloaded.".into());
            }
            Some(entry) => {
                // Same key keeps its partial data, so a refreshed link resumes where it stopped.
                entry.request = request;
                entry.status = Status::Queued;
                entry.error = None;
                entry.clone()
            }
            None => {
                let entry = Entry {
                    request,
                    status: Status::Queued,
                    done: 0,
                    total: 0,
                    bytes: 0,
                    file: None,
                    subtitle_files: Vec::new(),
                    error: None,
                    added: now(),
                };
                index.entries.push(entry.clone());
                entry
            }
        };
        downloads.save(&index)?;
        entry
    };
    let _ = app.emit("download-updated", &entry);
    downloads.spawn(&app, key)?;
    Ok(entry)
}

#[tauri::command]
pub fn pause_download(app: AppHandle, downloads: State<'_, Downloads>, key: String) -> Result<(), String> {
    let token = downloads.active.lock().unwrap().get(&key).cloned();
    if let Some(token) = token {
        downloads.update(&app, &key, |entry| entry.status = Status::Paused)?;
        token.cancel();
    }
    Ok(())
}

#[tauri::command]
pub fn resume_download(app: AppHandle, downloads: State<'_, Downloads>, key: String) -> Result<(), String> {
    let entry = downloads.entry(&key).ok_or("This download no longer exists.")?;
    if !matches!(entry.status, Status::Paused | Status::Failed) {
        return Ok(());
    }
    downloads.update(&app, &key, |entry| {
        entry.status = Status::Queued;
        entry.error = None;
    })?;
    downloads.spawn(&app, key)
}

#[tauri::command]
pub async fn remove_download(
    downloads: State<'_, Downloads>,
    key: String,
    delete_file: bool,
) -> Result<(), String> {
    validate_key(&key)?;
    let entry = {
        let mut index = downloads.index.lock().unwrap();
        let Some(position) = index.entries.iter().position(|entry| entry.request.key == key) else {
            return Ok(());
        };
        let entry = index.entries.remove(position);
        downloads.save(&index)?;
        entry
    };
    let token = downloads.active.lock().unwrap().get(&key).cloned();
    match token {
        // The running job deletes its partial data once it has stopped writing.
        Some(token) => token.cancel(),
        None => {
            let _ = tokio::fs::remove_dir_all(downloads.staging(&key)).await;
        }
    }
    if delete_file || entry.status != Status::Complete {
        let legacy = downloads.data_dir.join("offline-movies");
        for file in entry.file.iter().chain(&entry.subtitle_files) {
            match file.parent().filter(|parent| parent.starts_with(&legacy)) {
                Some(dir) => tokio::fs::remove_dir_all(dir).await,
                None => tokio::fs::remove_file(file).await,
            }
            .or_else(|error| if error.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(error) })
            .map_err(storage_error)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn offline_media(app: AppHandle, downloads: State<'_, Downloads>, key: String) -> Result<OfflineMedia, String> {
    let entry = downloads
        .entry(&key)
        .filter(|entry| entry.status == Status::Complete)
        .ok_or("This download is not available.")?;
    if !entry.file.as_ref().is_some_and(|file| file.is_file()) {
        return Err("The downloaded file was moved or deleted.".into());
    }
    let base = downloads.server.get_or_try_init(|| server::start(app.clone())).await?;
    Ok(OfflineMedia {
        video: format!("{base}/{key}/0"),
        subtitles: (1..=entry.subtitle_files.len()).map(|n| format!("{base}/{key}/{n}")).collect(),
    })
}

/// Android finishes HLS downloads by remuxing the .ts file to .mp4 in Kotlin, then reports back here.
#[tauri::command]
pub async fn finish_conversion(
    app: AppHandle,
    downloads: State<'_, Downloads>,
    key: String,
    error: Option<String>,
) -> Result<(), String> {
    let entry = downloads
        .entry(&key)
        .filter(|entry| entry.status == Status::Converting)
        .ok_or("This download is not being converted.")?;
    let ts = entry.file.ok_or("This download has no file.")?;
    let mp4 = ts.with_extension("mp4");
    let converted = error.is_none() && tokio::fs::metadata(&mp4).await.is_ok_and(|meta| meta.len() > 0);
    let file = if converted {
        let _ = tokio::fs::remove_file(&ts).await;
        mp4
    } else {
        let _ = tokio::fs::remove_file(&mp4).await;
        ts
    };
    let bytes = tokio::fs::metadata(&file).await.map_err(storage_error)?.len();
    downloads.update(&app, &key, |entry| {
        entry.status = Status::Complete;
        entry.file = Some(file);
        entry.bytes = bytes;
        entry.error = error.map(|error| format!("Saved as .ts because MP4 conversion failed: {error}"));
    })?;
    let _ = tokio::fs::remove_dir_all(downloads.staging(&key)).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tray_status_names_the_running_download() {
        let entry = |key: &str, status, done, total| Entry {
            request: DownloadRequest {
                key: key.into(),
                file_name: key.into(),
                title: key.into(),
                media_type: "movie".into(),
                tmdb_id: 1,
                season: None,
                episode: None,
                kind: StreamKind::Hls,
                url: String::new(),
                audio: None,
                quality: None,
                headers: HashMap::new(),
                subtitles: Vec::new(),
            },
            status,
            done,
            total,
            bytes: 0,
            file: None,
            subtitle_files: Vec::new(),
            error: None,
            added: 0,
        };
        let downloads = Downloads {
            data_dir: PathBuf::new(),
            default_folder: PathBuf::new(),
            index: Mutex::new(Index {
                folder: None,
                entries: vec![entry("Queued", Status::Queued, 0, 0), entry("Dune", Status::Downloading, 25, 100)],
            }),
            active: Mutex::default(),
            slots: Semaphore::new(MAX_ACTIVE),
            server: OnceCell::new(),
        };
        assert!(!downloads.is_busy());
        assert_eq!(downloads.tray_status(), "Moviebai: downloads finished");
        for key in ["Queued", "Dune"] {
            downloads.active.lock().unwrap().insert(key.into(), CancellationToken::new());
        }
        assert!(downloads.is_busy());
        assert_eq!(downloads.tray_status(), "Moviebai: 2 downloading\nDune: 25%");
    }

    #[test]
    fn classifies_captured_media() {
        assert_eq!(capture_kind("https://cdn.example/v/master.m3u8?token=1"), Some("hls"));
        assert_eq!(capture_kind("https://p.example/proxy?url=https%3A%2F%2Fx%2Fa.m3u8"), Some("hls"));
        assert_eq!(capture_kind("https://cdn.example/movie.MP4"), Some("file"));
        assert_eq!(capture_kind("https://subs.example/en.vtt"), Some("subtitle"));
        assert_eq!(capture_kind("https://cdn.example/seg-1.ts"), None);
        assert_eq!(capture_kind("https://cdn.example/dash/index_web.mpd?sc=1"), Some("dash"));
        assert_eq!(capture_kind("http://127.0.0.1:5000/token/movie-1/0.mp4"), None);
        assert_eq!(capture_kind("https://cdn.example/live/index.m3u"), Some("hls"));
        assert_eq!(capture_kind("https://cdn.example/stream?type=application/x-mpegURL"), Some("hls"));
        assert_eq!(capture_kind("https://cdn.example/clip.m4v"), Some("file"));
    }

    #[test]
    fn classifies_captured_media_by_content_type() {
        let hls = "application/vnd.apple.mpegurl; charset=utf-8";
        assert_eq!(capture_kind_from_type("https://cdn.example/playlist/abc", hls), Some("hls"));
        assert_eq!(capture_kind_from_type("https://cdn.example/p/1", "Application/X-MpegURL"), Some("hls"));
        assert_eq!(capture_kind_from_type("https://cdn.example/v/1", "video/mp4"), Some("file"));
        assert_eq!(capture_kind_from_type("https://cdn.example/d/1", "application/dash+xml"), Some("dash"));
        assert_eq!(capture_kind_from_type("https://cdn.example/s/en", "text/vtt"), Some("subtitle"));
        assert_eq!(capture_kind_from_type("https://cdn.example/seg-1.m4s", "video/mp4"), None);
        assert_eq!(capture_kind_from_type("https://cdn.example/page", "text/html"), None);
        assert_eq!(capture_kind_from_type("http://localhost:1420/x", hls), None);
    }

    #[test]
    fn detects_playback_traffic() {
        assert!(is_playback_traffic("https://cdn.example/dash/chunk-stream1-00018.m4s?sc=1", ""));
        assert!(is_playback_traffic("https://vidfast.example/p/manifest.vfm", "application/octet-stream"));
        assert!(is_playback_traffic("https://cdn.example/x/1", "video/mp2t"));
        assert!(!is_playback_traffic("https://cdn.example/app.js", "text/javascript"));
        assert!(!is_playback_traffic("http://localhost:1420/seg.ts", "video/mp2t"));
    }

    #[test]
    fn validates_keys() {
        assert!(validate_key("tv-1399-1-2").is_ok());
        assert!(validate_key("../etc").is_err());
        assert!(validate_key("").is_err());
    }
}
