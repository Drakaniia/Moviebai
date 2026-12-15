use crate::adblock::is_ad_url;
use url::Url;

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

/// Classifies a URL loaded by the player WebView: "hls", "dash", "file" or "subtitle".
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

#[cfg(test)]
mod tests {
    use super::*;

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
}
