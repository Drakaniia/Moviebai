mod capture;
pub mod commands;
mod dash;
mod files;
mod hls;
mod job;
mod mp4_subs;
mod server;

pub use capture::{capture_kind, capture_kind_from_type, is_playback_traffic};

use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, hash_map},
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{OnceCell, Semaphore};
use tokio_util::sync::CancellationToken;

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

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleInput {
    pub url: String,
    #[serde(default)]
    pub lang: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub default: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSubtitle {
    pub path: PathBuf,
    #[serde(default)]
    pub lang: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub default: bool,
}

/// Accepts legacy `["url"]` entries alongside `{ url, lang, label, default }` objects.
fn de_subtitles<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Vec<SubtitleInput>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Item {
        Url(String),
        Full(SubtitleInput),
    }
    let items = Vec::<Item>::deserialize(deserializer)?;
    Ok(items
        .into_iter()
        .map(|item| match item {
            Item::Url(url) => SubtitleInput { url, ..Default::default() },
            Item::Full(full) => full,
        })
        .collect())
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
    #[serde(default, deserialize_with = "de_subtitles")]
    subtitles: Vec<SubtitleInput>,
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
    #[serde(default)]
    saved_subtitles: Vec<SavedSubtitle>,
    #[serde(default)]
    embedded_subtitles: bool,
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
#[serde(rename_all = "camelCase")]
pub struct OfflineSubtitle {
    pub url: String,
    pub lang: String,
    pub label: String,
    pub default: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineMedia {
    video: String,
    subtitles: Vec<String>,
    subtitle_tracks: Vec<OfflineSubtitle>,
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
            saved_subtitles: Vec::new(),
            embedded_subtitles: false,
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

    fn app_subtitle_dir(&self, key: &str) -> PathBuf {
        self.data_dir.join("subtitles").join(key)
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
            saved_subtitles: Vec::new(),
            embedded_subtitles: false,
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
    fn validates_keys() {
        assert!(validate_key("tv-1399-1-2").is_ok());
        assert!(validate_key("../etc").is_err());
        assert!(validate_key("").is_err());
    }
}
