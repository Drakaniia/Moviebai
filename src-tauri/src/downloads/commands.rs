use super::{
    files::store_subtitles, job, mp4_subs, now, server, storage_error, validate_key,
    DownloadRequest, Downloads, Entry, FolderInfo, OfflineMedia, OfflineSubtitle, Status,
    MAX_SUBTITLES,
};
use crate::adblock::is_ad_url;
use crate::proxy::validate_proxy_url;
use std::collections::HashMap;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, State};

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
    request.subtitles.retain(|sub| validate_proxy_url(&sub.url).is_ok());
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
                    saved_subtitles: Vec::new(),
                    embedded_subtitles: false,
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
        let _ = tokio::fs::remove_dir_all(downloads.app_subtitle_dir(&key)).await;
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
    let subtitles: Vec<String> = (1..=entry.subtitle_files.len()).map(|n| format!("{base}/{key}/{n}")).collect();
    let subtitle_tracks = subtitles
        .iter()
        .enumerate()
        .map(|(idx, url)| {
            let meta = entry.saved_subtitles.get(idx);
            OfflineSubtitle {
                url: url.clone(),
                lang: meta.map(|m| m.lang.clone()).unwrap_or_default(),
                label: meta
                    .map(|m| m.label.clone())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| format!("Subtitle {}", idx + 1)),
                default: meta.map_or(idx == 0, |m| m.default),
            }
        })
        .collect();
    Ok(OfflineMedia { video: format!("{base}/{key}/0"), subtitles, subtitle_tracks })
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
    let ext = ts.extension().and_then(|e| e.to_str()).unwrap_or("ts");
    let audio = ts.with_extension(format!("audio.{ext}"));
    let mp4 = ts.with_extension("mp4");
    let converted = error.is_none() && tokio::fs::metadata(&mp4).await.is_ok_and(|meta| meta.len() > 0);
    let file = if converted {
        if mp4 != ts {
            let _ = tokio::fs::remove_file(&ts).await;
        }
        let _ = tokio::fs::remove_file(&audio).await;
        mp4
    } else {
        if mp4 != ts {
            let _ = tokio::fs::remove_file(&mp4).await;
        }
        ts
    };
    let staged_subs: Vec<mp4_subs::SubtitleTrackInput> = entry
        .saved_subtitles
        .iter()
        .filter(|s| s.path.is_file())
        .map(|s| mp4_subs::SubtitleTrackInput {
            path: s.path.clone(),
            lang: s.lang.clone(),
            label: s.label.clone(),
            default: s.default,
        })
        .collect();
    let embedded = if converted && !staged_subs.is_empty() {
        mp4_subs::inject_subtitles(&file, &staged_subs).await.is_ok_and(|n| n > 0)
    } else {
        false
    };
    let (subtitle_files, saved_subtitles) =
        store_subtitles(&downloads.app_subtitle_dir(&key), &file, &staged_subs, embedded).await;
    let bytes = tokio::fs::metadata(&file).await.map_err(storage_error)?.len();
    downloads.update(&app, &key, |entry| {
        entry.status = Status::Complete;
        entry.file = Some(file);
        entry.bytes = bytes;
        entry.subtitle_files = subtitle_files;
        entry.saved_subtitles = saved_subtitles;
        entry.embedded_subtitles = embedded;
        entry.error = error.map(|error| format!("Saved as .ts because MP4 conversion failed: {error}"));
    })?;
    let _ = tokio::fs::remove_dir_all(downloads.staging(&key)).await;
    Ok(())
}
