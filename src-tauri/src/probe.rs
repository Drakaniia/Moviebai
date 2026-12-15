use crate::adblock::{is_ad_url, AdblockState};
use crate::proxy::{build_header_map, http_client, validate_proxy_url};
use reqwest::header::{HeaderName, HeaderValue, USER_AGENT};
use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::time::Duration;

const MAX_PROBE_BYTES: usize = 128 * 1024;
const PROBE_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    ok: bool,
    status: u16,
    latency_ms: u64,
    verified: bool,
    has_player: bool,
    challenged: bool,
}

#[derive(Debug, PartialEq, Eq)]
struct HtmlHealth {
    ok: bool,
    verified: bool,
    has_player: bool,
    challenged: bool,
}

fn extract_visible_text(html_lower: &str) -> String {
    let bytes = html_lower.as_bytes();
    let mut out = String::with_capacity(html_lower.len().min(4096));
    let mut i = 0;
    let mut last_space = true;

    while i < bytes.len() {
        if bytes[i] == b'<' {
            let rest = &html_lower[i..];
            if rest.starts_with("<script") {
                if let Some(end) = rest.find("</script>") {
                    i += end + "</script>".len();
                    continue;
                }
                break;
            }
            if rest.starts_with("<style") {
                if let Some(end) = rest.find("</style>") {
                    i += end + "</style>".len();
                    continue;
                }
                break;
            }
            if let Some(end) = rest.find('>') {
                i += end + 1;
                if !last_space {
                    out.push(' ');
                    last_space = true;
                }
                continue;
            }
            break;
        }
        let ch = html_lower[i..].chars().next().unwrap_or(' ');
        i += ch.len_utf8();
        if ch.is_whitespace() {
            if !last_space {
                out.push(' ');
                last_space = true;
            }
        } else {
            out.push(ch);
            last_space = false;
        }
    }
    out
}

fn html_contains_title(html_lower: &str, title: &str) -> bool {
    let needle = title.trim().to_ascii_lowercase();
    if needle.len() < 3 {
        return false;
    }
    if html_lower.contains(&needle) {
        return true;
    }
    // Handle HTML-escaped '&' or apostrophes in titles (e.g. "Ocean's Eleven", "Fast & Furious")
    if needle.contains('&') || needle.contains('\'') {
        let unescaped = html_lower
            .replace("&amp;", "&")
            .replace("&#39;", "'")
            .replace("&#x27;", "'")
            .replace("&apos;", "'");
        return unescaped.contains(&needle);
    }
    false
}

fn evaluate_probe_html(html: &str, title: Option<&str>) -> HtmlHealth {
    if html.trim().len() < 100 {
        return HtmlHealth {
            ok: false,
            verified: false,
            has_player: false,
            challenged: false,
        };
    }

    let html_lower = html.to_ascii_lowercase();
    let visible = extract_visible_text(&html_lower);

    const CHALLENGE_MARKERS: &[&str] = &[
        "just a moment...",
        "checking your browser",
        "attention required! | cloudflare",
        "enable javascript and cookies to continue",
        "verify you are human",
    ];
    if CHALLENGE_MARKERS.iter().any(|m| visible.contains(m))
        || html_lower.contains("cf-browser-verification")
    {
        return HtmlHealth {
            ok: false,
            verified: false,
            has_player: false,
            challenged: true,
        };
    }

    const DEAD_MARKERS: &[&str] = &[
        "this domain is for sale",
        "domain is for sale",
        "buy this domain",
        "domain is parked",
        "sedoparking",
        "hugedomains",
        "movie not found",
        "media not found",
        "video not found",
        "file not found",
        "no media found",
        "no sources found",
        "this video is unavailable",
        "media is unavailable",
        "content is unavailable",
        "video has been removed",
        "file was deleted",
        "404 not found",
        "error 404",
        "page not found",
        "nothing was found",
        "sorry, we couldn't find",
        "access denied",
    ];
    if DEAD_MARKERS.iter().any(|m| visible.contains(m)) {
        return HtmlHealth {
            ok: false,
            verified: false,
            has_player: false,
            challenged: false,
        };
    }

    const PLAYER_MARKERS: &[&str] = &[
        "<video",
        "<iframe",
        "jwplayer",
        "hls.js",
        "vidstack",
        "plyr",
        "vplayer",
        "videojs",
        "video-js",
        "artplayer",
        "clappr",
        "shaka-player",
        "dash.js",
    ];
    let has_player = PLAYER_MARKERS.iter().any(|m| html_lower.contains(m));
    let matches_title = title.is_some_and(|t| html_contains_title(&html_lower, t));

    HtmlHealth {
        ok: true,
        verified: has_player && matches_title,
        has_player,
        challenged: false,
    }
}

#[tauri::command]
pub async fn probe_url(
    url: String,
    headers: Option<HashMap<String, String>>,
    timeout_ms: Option<u64>,
    title: Option<String>,
    adblock: tauri::State<'_, AdblockState>,
) -> Result<ProbeResult, String> {
    if adblock.enabled.load(Ordering::Relaxed) && is_ad_url(&url) {
        adblock.blocked_count.fetch_add(1, Ordering::Relaxed);
        return Ok(ProbeResult {
            ok: false,
            status: 0,
            latency_ms: 0,
            verified: false,
            has_player: false,
            challenged: false,
        });
    }
    let parsed = validate_proxy_url(&url)?;
    let mut header_map = build_header_map(headers)?;
    header_map.insert(USER_AGENT, HeaderValue::from_static(PROBE_USER_AGENT));
    header_map
        .entry(HeaderName::from_static("accept"))
        .or_insert(HeaderValue::from_static(
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        ));
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(3000).clamp(500, 10000));
    let started = std::time::Instant::now();

    match http_client()
        .get(parsed)
        .headers(header_map)
        .timeout(timeout)
        .send()
        .await
    {
        Ok(mut res) => {
            let status = res.status().as_u16();
            if !(200..400).contains(&status) {
                return Ok(ProbeResult {
                    ok: false,
                    status,
                    latency_ms: started.elapsed().as_millis() as u64,
                    verified: false,
                    has_player: false,
                    challenged: status == 403 || status == 429,
                });
            }

            if adblock.enabled.load(Ordering::Relaxed) && is_ad_url(res.url().as_str()) {
                return Ok(ProbeResult {
                    ok: false,
                    status,
                    latency_ms: started.elapsed().as_millis() as u64,
                    verified: false,
                    has_player: false,
                    challenged: false,
                });
            }

            let content_type = res
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_ascii_lowercase();

            // Direct media streams do not need HTML body inspection
            if content_type.starts_with("video/") || content_type.contains("octet-stream") {
                return Ok(ProbeResult {
                    ok: true,
                    status,
                    latency_ms: started.elapsed().as_millis() as u64,
                    verified: true,
                    has_player: true,
                    challenged: false,
                });
            }

            let mut buf = Vec::new();
            while buf.len() < MAX_PROBE_BYTES {
                match res.chunk().await {
                    Ok(Some(chunk)) => {
                        let remaining = MAX_PROBE_BYTES - buf.len();
                        buf.extend_from_slice(&chunk[..chunk.len().min(remaining)]);
                    }
                    _ => break,
                }
            }

            let latency_ms = started.elapsed().as_millis() as u64;
            let body = String::from_utf8_lossy(&buf);

            if content_type.contains("mpegurl") || body.trim_start().starts_with("#EXTM3U") {
                let valid_hls = body.contains("#EXTM3U");
                return Ok(ProbeResult {
                    ok: valid_hls,
                    status,
                    latency_ms,
                    verified: valid_hls,
                    has_player: valid_hls,
                    challenged: false,
                });
            }

            let health = evaluate_probe_html(&body, title.as_deref());
            Ok(ProbeResult {
                ok: health.ok,
                status,
                latency_ms,
                verified: health.verified,
                has_player: health.has_player,
                challenged: health.challenged,
            })
        }
        Err(_) => Ok(ProbeResult {
            ok: false,
            status: 0,
            latency_ms: started.elapsed().as_millis() as u64,
            verified: false,
            has_player: false,
            challenged: false,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_embed_health_and_rejects_parked_and_soft_404_pages() {
        let parked = "<html><body><div class=\"card\"><h1>This domain is for sale</h1><p>Contact the owner to buy this domain today.</p></div></body></html>";
        let res = evaluate_probe_html(parked, Some("Fight Club"));
        assert!(!res.ok);
        assert!(!res.challenged);

        let soft_404 = "<html><head><title>404 Not Found</title></head><body><h1>Movie not found</h1><p>The requested title is unavailable.</p></body></html>";
        assert!(!evaluate_probe_html(soft_404, Some("Fight Club")).ok);

        let challenge = "<html><head><title>Just a moment...</title></head><body><p>Checking your browser before accessing the player...</p></body></html>";
        let chal = evaluate_probe_html(challenge, Some("Fight Club"));
        assert!(!chal.ok);
        assert!(chal.challenged);

        // Script-only fake 404 string (like VidAPI's top-frame guard) must not fail a real player
        let vidapi_style = "<html><head><title>VidAPI - Fight Club</title><script>if(window!==window.top)return;var t='404 — Page Not Found';</script></head><body><iframe src='https://stream.example/e/550'></iframe></body></html>";
        let verified = evaluate_probe_html(vidapi_style, Some("Fight Club"));
        assert!(verified.ok);
        assert!(verified.has_player);
        assert!(verified.verified);

        let shell = "<html><head><title>Generic Shell</title></head><body><div id='root'>Loading application shell for streaming...</div></body></html>";
        let shell_res = evaluate_probe_html(shell, Some("Fight Club"));
        assert!(shell_res.ok);
        assert!(!shell_res.has_player);
        assert!(!shell_res.verified);
    }
}
