use super::{DownloadRequest, Downloads, Status, StreamKind, dash, hls, storage_error};
use crate::{build_header_map, validate_proxy_url};
use futures_util::{TryStreamExt, stream};
use reqwest::{Client, Response, StatusCode, header, header::HeaderMap, redirect::Policy};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
use tokio::{fs, io::AsyncWriteExt};
use url::Url;

const PARALLEL_SEGMENTS: usize = 6;
const MAX_PLAYLIST_BYTES: usize = 8 * 1024 * 1024;
const MAX_SEGMENT_BYTES: usize = 256 * 1024 * 1024;
const MAX_SUBTITLE_BYTES: usize = 5 * 1024 * 1024;

#[derive(Serialize)]
pub struct Probe {
    kind: StreamKind,
    variants: Vec<hls::Variant>,
}

struct Progress<'a> {
    app: &'a AppHandle,
    key: &'a str,
    done: AtomicU64,
    total: AtomicU64,
    bytes: AtomicU64,
    last: Mutex<Instant>,
}

impl<'a> Progress<'a> {
    fn new(app: &'a AppHandle, key: &'a str) -> Self {
        Self {
            app,
            key,
            done: AtomicU64::new(0),
            total: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            last: Mutex::new(Instant::now() - Duration::from_secs(1)),
        }
    }

    fn add(&self, done: u64, bytes: u64) {
        self.done.fetch_add(done, Ordering::Relaxed);
        self.bytes.fetch_add(bytes, Ordering::Relaxed);
        self.emit(false);
    }

    fn emit(&self, force: bool) {
        {
            let mut last = self.last.lock().unwrap();
            if !force && last.elapsed() < Duration::from_millis(250) {
                return;
            }
            *last = Instant::now();
        }
        let load = |value: &AtomicU64| value.load(Ordering::Relaxed);
        self.app.state::<Downloads>().progress(
            self.app,
            self.key,
            load(&self.done),
            load(&self.total),
            load(&self.bytes),
        );
    }
}

fn client() -> &'static Client {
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

fn request_headers(headers: &HashMap<String, String>) -> Result<HeaderMap, String> {
    let mut map = build_header_map(Some(headers.clone()))?;
    for name in [header::RANGE, header::ACCEPT_ENCODING, header::COOKIE] {
        map.remove(name);
    }
    Ok(map)
}

async fn send(url: &str, headers: &HeaderMap) -> Result<Response, String> {
    let response = client()
        .get(validate_proxy_url(url)?)
        .headers(headers.clone())
        .send()
        .await
        .map_err(|error| format!("Could not reach the video source: {}", error.without_url()))?;
    if !response.status().is_success() {
        return Err(format!(
            "The video source returned HTTP {}. The link may have expired: play the title again, then retry.",
            response.status().as_u16()
        ));
    }
    Ok(response)
}

async fn read_limited(mut response: Response, limit: usize) -> Result<Vec<u8>, String> {
    let mut data = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("Download interrupted: {}", error.without_url()))?
    {
        if data.len() + chunk.len() > limit {
            return Err("The source returned more data than expected.".into());
        }
        data.extend_from_slice(&chunk);
    }
    Ok(data)
}

async fn get_bytes(url: &str, headers: &HeaderMap, limit: usize) -> Result<Vec<u8>, String> {
    let mut attempt = 0;
    loop {
        let result = match send(url, headers).await {
            Ok(response) => read_limited(response, limit).await,
            Err(error) => Err(error),
        };
        match result {
            Err(_) if attempt < 3 => {
                attempt += 1;
                tokio::time::sleep(Duration::from_secs(attempt)).await;
            }
            result => return result,
        }
    }
}

pub async fn probe(url: &str, headers: &HashMap<String, String>) -> Result<Probe, String> {
    let headers = request_headers(headers)?;
    let mut response = send(url, &headers).await?;
    let base = response.url().clone();
    let first = response.chunk().await.ok().flatten().unwrap_or_default();
    if dash::is_manifest(&first) {
        let mut text = first.to_vec();
        text.extend(read_limited(response, MAX_PLAYLIST_BYTES).await?);
        let variants = dash::variants(&String::from_utf8_lossy(&text), &base)?;
        return Ok(Probe { kind: StreamKind::Dash, variants });
    }
    if !hls::is_playlist(&first) {
        let variant = hls::Variant { url: url.into(), audio: None, label: "Original".into(), bandwidth: 0, height: 0 };
        return Ok(Probe { kind: StreamKind::File, variants: vec![variant] });
    }
    let mut text = first.to_vec();
    text.extend(read_limited(response, MAX_PLAYLIST_BYTES).await?);
    let variants = match hls::parse(&String::from_utf8_lossy(&text), &base)? {
        hls::Playlist::Master(variants) => variants,
        hls::Playlist::Media(_) => {
            vec![hls::Variant { url: url.into(), audio: None, label: "Original".into(), bandwidth: 0, height: 0 }]
        }
    };
    Ok(Probe { kind: StreamKind::Hls, variants })
}

async fn media_playlist(kind: StreamKind, url: &str, headers: &HeaderMap) -> Result<hls::MediaPlaylist, String> {
    if kind == StreamKind::Dash {
        // DASH variant URLs are the manifest URL with the representation id as fragment.
        let id = Url::parse(url).ok().and_then(|url| url.fragment().map(String::from)).unwrap_or_default();
        let response = send(url, headers).await?;
        let base = response.url().clone();
        let text = read_limited(response, MAX_PLAYLIST_BYTES).await?;
        return dash::media(&String::from_utf8_lossy(&text), &base, &id);
    }
    let mut url = url.to_string();
    for _ in 0..2 {
        let response = send(&url, headers).await?;
        let base = response.url().clone();
        let text = read_limited(response, MAX_PLAYLIST_BYTES).await?;
        match hls::parse(&String::from_utf8_lossy(&text), &base)? {
            hls::Playlist::Media(media) => return Ok(media),
            hls::Playlist::Master(variants) => url = variants[0].url.clone(),
        }
    }
    Err("The stream playlist could not be resolved.".into())
}

async fn write_atomic(path: &Path, data: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, data).await.map_err(storage_error)?;
    fs::rename(&tmp, path).await.map_err(storage_error)
}

/// Downloads every segment of one rendition into `dir`, then joins them into a single file.
async fn download_track(
    playlist: &hls::MediaPlaylist,
    headers: &HeaderMap,
    dir: &Path,
    progress: &Progress<'_>,
) -> Result<PathBuf, String> {
    fs::create_dir_all(dir).await.map_err(storage_error)?;
    let mut keys = HashMap::new();
    for key in playlist.segments.iter().filter_map(|segment| segment.key.as_ref()) {
        if !keys.contains_key(&key.uri) {
            keys.insert(key.uri.clone(), get_bytes(&key.uri, headers, 1024).await?);
        }
    }
    let is_ts = playlist.init.is_none();
    stream::iter(playlist.segments.iter().enumerate().map(Ok))
        .try_for_each_concurrent(PARALLEL_SEGMENTS, |(index, segment)| {
            let keys = &keys;
            async move {
                let path = dir.join(format!("{index:05}.seg"));
                if let Ok(meta) = fs::metadata(&path).await {
                    progress.add(1, meta.len());
                    return Ok::<_, String>(());
                }
                let mut data = get_bytes(&segment.url, headers, MAX_SEGMENT_BYTES).await?;
                if let Some(key) = &segment.key {
                    data = hls::decrypt(&data, &keys[&key.uri], key.iv.unwrap_or(hls::sequence_iv(segment.sequence)))?;
                }
                let data = if is_ts { hls::ts_payload(&data) } else { &data[..] };
                write_atomic(&path, data).await?;
                progress.add(1, data.len() as u64);
                Ok(())
            }
        })
        .await?;

    let output = dir.with_extension(if is_ts { "ts" } else { "mp4" });
    let mut file = fs::File::create(&output).await.map_err(storage_error)?;
    if let Some(init) = &playlist.init {
        file.write_all(&get_bytes(init, headers, MAX_SEGMENT_BYTES).await?).await.map_err(storage_error)?;
    }
    for index in 0..playlist.segments.len() {
        let mut segment = fs::File::open(dir.join(format!("{index:05}.seg"))).await.map_err(storage_error)?;
        tokio::io::copy(&mut segment, &mut file).await.map_err(storage_error)?;
    }
    file.sync_all().await.map_err(storage_error)?;
    Ok(output)
}

/// Downloads a segmented (HLS or DASH) stream: video track plus optional separate audio track.
async fn fetch_segments(
    request: &DownloadRequest,
    headers: &HeaderMap,
    staging: &Path,
    progress: &Progress<'_>,
) -> Result<(Vec<PathBuf>, &'static str), String> {
    let video = media_playlist(request.kind, &request.url, headers).await?;
    let audio = match &request.audio {
        Some(url) => Some(media_playlist(request.kind, url, headers).await?),
        None => None,
    };
    let count = video.segments.len() + audio.as_ref().map_or(0, |audio| audio.segments.len());
    // A refreshed link with a different segment layout or quality cannot reuse cached segments.
    let marker = staging.join("segments");
    let signature = format!("{count}:{}", request.quality.as_deref().unwrap_or(""));
    if fs::read_to_string(&marker).await.ok().as_deref() != Some(signature.as_str()) {
        for dir in ["video", "audio"] {
            let _ = fs::remove_dir_all(staging.join(dir)).await;
        }
        fs::write(&marker, signature).await.map_err(storage_error)?;
    }
    progress.total.store(count as u64, Ordering::Relaxed);
    let mut inputs = vec![download_track(&video, headers, &staging.join("video"), progress).await?];
    if let Some(audio) = audio {
        inputs.push(download_track(&audio, headers, &staging.join("audio"), progress).await?);
    }
    Ok((inputs, if video.init.is_some() { "mp4" } else { "ts" }))
}

async fn fetch_file(
    url: &str,
    headers: &HeaderMap,
    staging: &Path,
    progress: &Progress<'_>,
) -> Result<(Vec<PathBuf>, &'static str), String> {
    let path = staging.join("video.part");
    let have = fs::metadata(&path).await.map_or(0, |meta| meta.len());
    let mut headers = headers.clone();
    headers.insert(header::ACCEPT_ENCODING, header::HeaderValue::from_static("identity"));
    if have > 0 {
        headers.insert(header::RANGE, format!("bytes={have}-").parse().map_err(storage_error)?);
    }
    let mut response = send(url, &headers).await?;
    let append = have > 0 && response.status() == StatusCode::PARTIAL_CONTENT;
    let mut received = if append { have } else { 0 };
    let total = response.content_length().map(|length| length + received);
    let mut file = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(append)
        .truncate(!append)
        .open(&path)
        .await
        .map_err(storage_error)?;
    progress.total.store(total.unwrap_or(0), Ordering::Relaxed);
    progress.add(received, received);
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("Download interrupted: {}", error.without_url()))?
    {
        file.write_all(&chunk).await.map_err(storage_error)?;
        received += chunk.len() as u64;
        progress.add(chunk.len() as u64, chunk.len() as u64);
    }
    file.sync_all().await.map_err(storage_error)?;
    if total.is_some_and(|total| total != received) {
        return Err("Download interrupted before the full video arrived.".into());
    }
    let mut head = [0u8; 4096];
    let read = tokio::io::AsyncReadExt::read(&mut fs::File::open(&path).await.map_err(storage_error)?, &mut head)
        .await
        .map_err(storage_error)?;
    let ext = if head[..read].get(4..8) == Some(b"ftyp") {
        "mp4"
    } else if head[..read].starts_with(b"\x1a\x45\xdf\xa3") {
        if head[..read].windows(4).any(|part| part == b"webm") { "webm" } else { "mkv" }
    } else {
        return Err("The source did not return a supported video file.".into());
    };
    Ok((vec![path], ext))
}

async fn fetch_subtitles(urls: &[String], headers: &HeaderMap, staging: &Path) -> Vec<(PathBuf, &'static str)> {
    let mut saved = Vec::new();
    for (index, url) in urls.iter().enumerate() {
        // Subtitles are optional extras; a failed one must not fail the video.
        let Ok(data) = get_bytes(url, headers, MAX_SUBTITLE_BYTES).await else { continue };
        let ext = if Url::parse(url).is_ok_and(|u| u.path().to_ascii_lowercase().ends_with(".srt")) { "srt" } else { "vtt" };
        let path = staging.join(format!("sub{index}.{ext}"));
        if fs::write(&path, data).await.is_ok() {
            saved.push((path, ext));
        }
    }
    saved
}

fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c })
        .collect();
    let cleaned = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let cleaned: String = cleaned.trim_matches(['.', ' ']).chars().take(120).collect();
    if cleaned.is_empty() { "Moviebai video".into() } else { cleaned }
}

fn unique_path(folder: &Path, base: &str, ext: &str) -> PathBuf {
    let mut path = folder.join(format!("{base}.{ext}"));
    let mut n = 2;
    while path.exists() {
        path = folder.join(format!("{base} ({n}).{ext}"));
        n += 1;
    }
    path
}

async fn move_file(from: &Path, to: &Path) -> Result<(), String> {
    if fs::rename(from, to).await.is_err() {
        // Rename fails across drives; copy instead.
        fs::copy(from, to).await.map_err(storage_error)?;
        let _ = fs::remove_file(from).await;
    }
    Ok(())
}

#[cfg(not(target_os = "android"))]
async fn remux(inputs: &[PathBuf], output: &Path) -> Result<(), String> {
    let exe = std::env::current_exe()
        .ok()
        .and_then(|exe| Some(exe.parent()?.join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" })))
        .filter(|path| path.is_file())
        .unwrap_or_else(|| "ffmpeg".into());
    let partial = output.with_extension("mp4.part");
    let mut command = tokio::process::Command::new(exe);
    command.args(["-hide_banner", "-loglevel", "error", "-y"]);
    for input in inputs {
        command.arg("-i").arg(input);
    }
    let audio = if inputs.len() > 1 { "1:a?" } else { "0:a?" };
    command
        .args(["-map", "0:v?", "-map", audio, "-c", "copy", "-movflags", "+faststart", "-f", "mp4"])
        .arg(&partial)
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let result = command.output().await.map_err(|error| format!("Could not start ffmpeg: {error}"))?;
    if !result.status.success() {
        let _ = fs::remove_file(&partial).await;
        let stderr = String::from_utf8_lossy(&result.stderr);
        return Err(format!("Could not convert the video to MP4: {}", stderr.lines().last().unwrap_or("ffmpeg failed")));
    }
    fs::rename(&partial, output).await.map_err(storage_error)
}

/// Puts the finished video in the download folder. Returns the path and whether it is final.
async fn place_video(kind: StreamKind, inputs: &[PathBuf], ext: &str, folder: &Path, base: &str) -> Result<(PathBuf, bool), String> {
    #[cfg(not(target_os = "android"))]
    if kind != StreamKind::File {
        let target = unique_path(folder, base, "mp4");
        remux(inputs, &target).await?;
        return Ok((target, true));
    }
    let _ = kind;
    let target = unique_path(folder, base, ext);
    move_file(&inputs[0], &target).await?;
    // Android has no ffmpeg; the WebView converts .ts to .mp4 via MediaMuxer afterwards.
    Ok((target, ext != "ts"))
}

pub async fn run(app: &AppHandle, key: &str) -> Result<(), String> {
    let downloads = app.state::<Downloads>();
    let _slot = downloads.slots.acquire().await.map_err(|_| "Downloads are unavailable.".to_string())?;
    let entry = downloads.update(app, key, |entry| entry.status = Status::Downloading)?;
    let request = &entry.request;
    let headers = request_headers(&request.headers)?;
    let staging = downloads.staging(key);
    fs::create_dir_all(&staging).await.map_err(storage_error)?;
    let progress = Progress::new(app, key);
    let (inputs, ext) = match request.kind {
        StreamKind::File => fetch_file(&request.url, &headers, &staging, &progress).await?,
        StreamKind::Hls | StreamKind::Dash => fetch_segments(request, &headers, &staging, &progress).await?,
    };
    progress.emit(true);
    let subtitles = fetch_subtitles(&request.subtitles, &headers, &staging).await;
    downloads.update(app, key, |entry| entry.status = Status::Converting)?;

    let folder = downloads.folder();
    fs::create_dir_all(&folder).await.map_err(storage_error)?;
    let (file, done) = place_video(request.kind, &inputs, ext, &folder, &sanitize_file_name(&request.file_name)).await?;
    let stem = file.with_extension("");
    let mut subtitle_files = Vec::new();
    for (index, (path, ext)) in subtitles.iter().enumerate() {
        let suffix = if subtitles.len() == 1 { String::new() } else { format!(".{}", index + 1) };
        let target = PathBuf::from(format!("{}{suffix}.{ext}", stem.display()));
        if move_file(path, &target).await.is_ok() {
            subtitle_files.push(target);
        }
    }
    let bytes = fs::metadata(&file).await.map_err(storage_error)?.len();
    downloads.update(app, key, |entry| {
        entry.file = Some(file);
        entry.bytes = bytes;
        entry.subtitle_files = subtitle_files;
        if done {
            entry.status = Status::Complete;
        }
    })?;
    if done {
        let _ = fs::remove_dir_all(&staging).await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_file_names() {
        assert_eq!(sanitize_file_name("Mission: Impossible / Part 1?"), "Mission Impossible Part 1");
        assert_eq!(sanitize_file_name(" ..Mr. Robot.. "), "Mr. Robot");
        assert_eq!(sanitize_file_name("<>"), "Moviebai video");
    }

    /// Network + ffmpeg check against a public HLS stream: `cargo test -- --ignored real_hls`.
    #[test]
    #[ignore]
    fn real_hls_stream_becomes_mp4() {
        tauri::async_runtime::block_on(async {
            let url = "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8";
            let probe = probe(url, &HashMap::new()).await.unwrap();
            assert_eq!(probe.kind, StreamKind::Hls);
            assert!(probe.variants.len() > 1, "expected a quality list");
            let variant = probe.variants.iter().min_by_key(|v| v.bandwidth).unwrap();
            let headers = request_headers(&HashMap::new()).unwrap();
            let playlist = media_playlist(StreamKind::Hls, &variant.url, &headers).await.unwrap();
            let dir = std::env::temp_dir().join(format!("moviebai-e2e-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let ts = dir.join("video.ts");
            let mut joined = Vec::new();
            for segment in playlist.segments.iter().take(3) {
                let data = get_bytes(&segment.url, &headers, MAX_SEGMENT_BYTES).await.unwrap();
                joined.extend_from_slice(hls::ts_payload(&data));
            }
            std::fs::write(&ts, joined).unwrap();
            let mp4 = dir.join("video.mp4");
            remux(&[ts], &mp4).await.unwrap();
            let head = std::fs::read(&mp4).unwrap();
            assert_eq!(&head[4..8], b"ftyp", "output is not an MP4");
            std::fs::remove_dir_all(dir).unwrap();
        });
    }

    #[test]
    fn picks_unused_file_names() {
        let dir = std::env::temp_dir().join(format!("moviebai-test-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("Film.mp4"), b"").unwrap();
        assert_eq!(unique_path(&dir, "Film", "mp4"), dir.join("Film (2).mp4"));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
