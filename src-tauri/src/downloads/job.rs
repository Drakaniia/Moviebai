use super::files::{place_video, sanitize_file_name, store_subtitles, write_atomic};
use super::mp4_subs::{self, SubtitleTrackInput};
use super::{DownloadRequest, Downloads, SavedSubtitle, Status, StreamKind, SubtitleInput, dash, hls, storage_error};
use crate::proxy::{build_header_map, validate_proxy_url};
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
#[serde(rename_all = "camelCase")]
pub struct Probe {
    kind: StreamKind,
    variants: Vec<hls::Variant>,
    master: bool,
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
        return Ok(Probe { kind: StreamKind::Dash, variants, master: true });
    }
    if !hls::is_playlist(&first) {
        let variant = hls::Variant { url: url.into(), audio: None, subtitles: Vec::new(), label: "Original".into(), bandwidth: 0, height: 0 };
        return Ok(Probe { kind: StreamKind::File, variants: vec![variant], master: false });
    }
    let mut text = first.to_vec();
    text.extend(read_limited(response, MAX_PLAYLIST_BYTES).await?);
    let (variants, master) = match hls::parse(&String::from_utf8_lossy(&text), &base)? {
        hls::Playlist::Master(variants) => (variants, true),
        hls::Playlist::Media(_) => (
            vec![hls::Variant { url: url.into(), audio: None, subtitles: Vec::new(), label: "Original".into(), bandwidth: 0, height: 0 }],
            false,
        ),
    };
    Ok(Probe { kind: StreamKind::Hls, variants, master })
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

/// Sniffs the body, since subtitle URLs (e.g. OpenSubtitles downloads) often carry no extension.
fn subtitle_ext(data: &[u8]) -> &'static str {
    let body = data.strip_prefix(b"\xef\xbb\xbf").unwrap_or(data);
    if body.trim_ascii_start().starts_with(b"WEBVTT") { "vtt" } else { "srt" }
}

fn default_sub_label(lang: &str, index: usize) -> String {
    match lang {
        "eng" => "English",
        "spa" => "Spanish",
        "fre" => "French",
        "ger" => "German",
        "ita" => "Italian",
        "por" => "Portuguese",
        "dut" => "Dutch",
        "pol" => "Polish",
        "rus" => "Russian",
        "ukr" => "Ukrainian",
        "tur" => "Turkish",
        "gre" => "Greek",
        "rum" => "Romanian",
        "hun" => "Hungarian",
        "cze" => "Czech",
        "swe" => "Swedish",
        "dan" => "Danish",
        "fin" => "Finnish",
        "nor" => "Norwegian",
        "ara" => "Arabic",
        "heb" => "Hebrew",
        "per" => "Persian",
        "hin" => "Hindi",
        "ind" => "Indonesian",
        "may" => "Malay",
        "tgl" => "Tagalog",
        "vie" => "Vietnamese",
        "tha" => "Thai",
        "chi" => "Chinese",
        "jpn" => "Japanese",
        "kor" => "Korean",
        _ => return format!("Subtitle {}", index + 1),
    }
    .to_string()
}

async fn fetch_subtitles(inputs: &[SubtitleInput], headers: &HeaderMap, staging: &Path) -> Vec<SubtitleTrackInput> {
    let mut saved = Vec::new();
    for (index, sub) in inputs.iter().enumerate() {
        // Subtitles are optional extras; a failed one must not fail the video.
        let Ok(mut data) = get_bytes(&sub.url, headers, MAX_SUBTITLE_BYTES).await else { continue };
        if hls::is_playlist(&data) {
            let Ok(base) = Url::parse(&sub.url) else { continue };
            let Ok(hls::Playlist::Media(playlist)) = hls::parse(&String::from_utf8_lossy(&data), &base) else { continue };
            let mut segments = Vec::new();
            for segment in &playlist.segments {
                if let Ok(seg_bytes) = get_bytes(&segment.url, headers, MAX_SUBTITLE_BYTES).await {
                    segments.push(seg_bytes);
                }
            }
            if segments.is_empty() {
                continue;
            }
            data = mp4_subs::merge_vtt_segments(&segments);
        }
        let ext = subtitle_ext(&data);
        let path = staging.join(format!("sub{index}.{ext}"));
        if fs::write(&path, data).await.is_ok() {
            let lang = mp4_subs::normalize_lang(sub.lang.as_deref());
            let label = sub
                .label
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .unwrap_or_else(|| default_sub_label(&lang, index));
            saved.push(SubtitleTrackInput { path, lang, label, default: sub.default });
        }
    }
    // Ensure exactly one track is default when subtitles exist.
    if let Some(first_default) = saved.iter().position(|s| s.default) {
        for (i, s) in saved.iter_mut().enumerate() {
            s.default = i == first_default;
        }
    } else if let Some(first) = saved.first_mut() {
        first.default = true;
    }
    saved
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
    let (file, done, embedded) =
        place_video(request.kind, &inputs, ext, &subtitles, &folder, &sanitize_file_name(&request.file_name)).await?;
    let (subtitle_files, saved_subtitles) = if done {
        store_subtitles(&downloads.app_subtitle_dir(key), &file, &subtitles, embedded).await
    } else {
        // Keep staged subtitle paths + metadata until Android finish_conversion completes.
        let staged = subtitles
            .iter()
            .map(|sub| SavedSubtitle {
                path: sub.path.clone(),
                lang: sub.lang.clone(),
                label: sub.label.clone(),
                default: sub.default,
            })
            .collect();
        (Vec::new(), staged)
    };
    let bytes = fs::metadata(&file).await.map_err(storage_error)?.len();
    downloads.update(app, key, |entry| {
        entry.file = Some(file);
        entry.bytes = bytes;
        entry.subtitle_files = subtitle_files;
        entry.saved_subtitles = saved_subtitles;
        entry.embedded_subtitles = embedded;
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
    use super::super::files::remux;
    use super::*;

    #[test]
    fn subtitle_ext_sniffs_body() {
        assert_eq!(subtitle_ext(b"1\n00:00:01,000 --> 00:00:02,000\nHi\n"), "srt");
        assert_eq!(subtitle_ext(b"\xef\xbb\xbf WEBVTT\n\n"), "vtt");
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
}
