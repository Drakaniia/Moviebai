use crate::adblock::{AdblockState, is_ad_url};
use crate::proxy::{http_client, validate_proxy_url};
use axum::{
    Router,
    extract::Query,
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use image::{ColorType, ImageFormat, codecs::jpeg::JpegEncoder, imageops::FilterType};
use serde::Deserialize;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Manager};
use tokio::net::TcpListener;
use uuid::Uuid;

const MAX_FETCH_BYTES: usize = 10 * 1024 * 1024;
const MAX_CACHE_FILES: usize = 180;
const TARGET_CACHE_FILES: usize = 140;
const MAX_CACHE_BYTES: u64 = 24 * 1024 * 1024;
const TARGET_CACHE_BYTES: u64 = 18 * 1024 * 1024;
const FETCH_TIMEOUT: Duration = Duration::from_secs(12);

#[derive(Clone)]
pub struct ImageCache {
    pub base_url: String,
    dir: PathBuf,
}

#[derive(Deserialize)]
struct ImageQuery {
    url: String,
    w: Option<u32>,
    q: Option<u8>,
}

fn cache_key(url: &str, max_width: u32, quality: u8) -> String {
    // 64-bit FNV-1a avoids adding a hashing crate for a local disk cache key.
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in format!("{url}|w={max_width}|q={quality}").bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn sniff_content_type(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        "image/png"
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else {
        "application/octet-stream"
    }
}

fn compress_image(raw: Vec<u8>, max_width: u32, quality: u8) -> Vec<u8> {
    let Ok(img) = image::load_from_memory(&raw) else {
        return raw;
    };
    let did_resize = max_width > 0 && img.width() > max_width;
    let resized = if did_resize {
        let new_h = ((img.height() as f64) * (max_width as f64 / img.width() as f64))
            .round()
            .max(1.0) as u32;
        img.resize_exact(max_width, new_h, FilterType::Triangle)
    } else {
        img
    };

    let has_alpha = match resized.color() {
        ColorType::Rgba8 | ColorType::Rgba16 | ColorType::La8 | ColorType::La16 | ColorType::Rgba32F => {
            resized.to_rgba8().pixels().any(|p| p[3] < 255)
        }
        _ => false,
    };

    let mut out = Vec::new();
    if has_alpha {
        if resized.write_to(&mut Cursor::new(&mut out), ImageFormat::Png).is_ok() {
            return if out.len() < raw.len() { out } else { raw };
        }
    } else {
        let rgb = resized.to_rgb8();
        let mut enc = JpegEncoder::new_with_quality(&mut out, quality.clamp(40, 92));
        if enc
            .encode(rgb.as_raw(), rgb.width(), rgb.height(), ColorType::Rgb8.into())
            .is_ok()
        {
            return if did_resize || out.len() < raw.len() { out } else { raw };
        }
    }
    raw
}

async fn prune_cache(dir: &Path) {
    let Ok(mut rd) = tokio::fs::read_dir(dir).await else {
        return;
    };
    let mut entries: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total_bytes: u64 = 0;

    while let Ok(Some(entry)) = rd.next_entry().await {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("tmp") {
            let _ = tokio::fs::remove_file(&path).await;
            continue;
        }
        if let Ok(meta) = entry.metadata().await
            && meta.is_file()
        {
            let size = meta.len();
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            total_bytes = total_bytes.saturating_add(size);
            entries.push((path, size, modified));
        }
    }

    if entries.len() <= MAX_CACHE_FILES && total_bytes <= MAX_CACHE_BYTES {
        return;
    }

    entries.sort_by_key(|(_, _, modified)| *modified);
    let mut remaining_files = entries.len();
    for (path, size, _) in entries {
        if remaining_files <= TARGET_CACHE_FILES && total_bytes <= TARGET_CACHE_BYTES {
            break;
        }
        if tokio::fs::remove_file(&path).await.is_ok() {
            remaining_files = remaining_files.saturating_sub(1);
            total_bytes = total_bytes.saturating_sub(size);
        }
    }
}

fn build_image_response(bytes: Vec<u8>) -> Response {
    let ct = sniff_content_type(&bytes);
    let mut res = (StatusCode::OK, bytes).into_response();
    let headers = res.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(ct));
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=31536000, immutable"),
    );
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    res
}

async fn handle_image(app: AppHandle, query: ImageQuery) -> Result<Response, StatusCode> {
    let adblock = app.state::<AdblockState>();
    if adblock.enabled.load(Ordering::Relaxed) && is_ad_url(&query.url) {
        adblock.blocked_count.fetch_add(1, Ordering::Relaxed);
        return Err(StatusCode::FORBIDDEN);
    }
    let parsed = validate_proxy_url(&query.url).map_err(|_| StatusCode::BAD_REQUEST)?;
    let max_width = query.w.unwrap_or(500).clamp(64, 1280);
    let quality = query.q.unwrap_or(72).clamp(40, 92);

    let dir = app.state::<ImageCache>().dir.clone();
    let key = cache_key(parsed.as_str(), max_width, quality);
    let target = dir.join(&key);

    if let Ok(bytes) = tokio::fs::read(&target).await
        && !bytes.is_empty()
    {
        return Ok(build_image_response(bytes));
    }

    let mut res = http_client()
        .get(parsed)
        .timeout(FETCH_TIMEOUT)
        .send()
        .await
        .map_err(|_| StatusCode::BAD_GATEWAY)?;

    if !res.status().is_success() {
        return Err(StatusCode::BAD_GATEWAY);
    }
    if let Some(len) = res.content_length()
        && len as usize > MAX_FETCH_BYTES
    {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }

    let mut raw = Vec::new();
    while let Ok(Some(chunk)) = res.chunk().await {
        if raw.len().saturating_add(chunk.len()) > MAX_FETCH_BYTES {
            return Err(StatusCode::PAYLOAD_TOO_LARGE);
        }
        raw.extend_from_slice(&chunk);
    }
    if raw.is_empty() {
        return Err(StatusCode::BAD_GATEWAY);
    }

    let compressed = tokio::task::spawn_blocking(move || compress_image(raw, max_width, quality))
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let tmp = dir.join(format!("{key}.{}.tmp", Uuid::new_v4().simple()));
    if tokio::fs::write(&tmp, &compressed).await.is_ok() {
        let _ = tokio::fs::rename(&tmp, &target).await;
        let dir_clone = dir.clone();
        tauri::async_runtime::spawn(async move {
            prune_cache(&dir_clone).await;
        });
    }

    Ok(build_image_response(compressed))
}

pub async fn start(app: AppHandle) -> Result<ImageCache, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Failed resolving cache dir: {e}"))?
        .join("img_cache");
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("Failed creating image cache dir: {e}"))?;

    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|e| format!("Failed binding image cache server: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed reading image cache port: {e}"))?
        .port();
    let token = Uuid::new_v4().simple().to_string();
    let route = format!("/{token}/img");
    let base_url = format!("http://127.0.0.1:{port}{route}");

    let app_handle = app.clone();
    let router = Router::new().route(
        &route,
        get(move |Query(query): Query<ImageQuery>| {
            let app = app_handle.clone();
            async move { handle_image(app, query).await }
        }),
    );

    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    Ok(ImageCache { base_url, dir })
}

#[tauri::command]
pub fn image_cache_base(cache: tauri::State<'_, ImageCache>) -> String {
    cache.base_url.clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compresses_and_resizes_png_to_smaller_jpeg() {
        let mut buf = Vec::new();
        let img = image::RgbImage::from_fn(800, 450, |x, y| {
            let n = x.wrapping_mul(374761393).wrapping_add(y.wrapping_mul(668265263));
            let m = n.wrapping_mul(1274126177) ^ (n >> 16);
            image::Rgb([(m & 255) as u8, ((m >> 8) & 255) as u8, ((m >> 16) & 255) as u8])
        });
        image::DynamicImage::ImageRgb8(img)
            .write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
            .expect("encode png");
        let out = compress_image(buf.clone(), 342, 72);
        assert_eq!(sniff_content_type(&out), "image/jpeg");
        assert!(out.len() < buf.len());
        let decoded = image::load_from_memory(&out).expect("decode jpeg");
        assert_eq!(decoded.width(), 342);
    }

    #[test]
    fn cache_key_varies_by_width_and_quality() {
        let a = cache_key("https://image.tmdb.org/t/p/w500/x.jpg", 342, 72);
        let b = cache_key("https://image.tmdb.org/t/p/w500/x.jpg", 185, 72);
        let c = cache_key("https://image.tmdb.org/t/p/w500/x.jpg", 342, 60);
        assert_ne!(a, b);
        assert_ne!(a, c);
    }
}
