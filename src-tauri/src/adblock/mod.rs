use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use url::Url;

mod rules;

use rules::{AD_DOMAIN_SUFFIXES, AD_PATH_MARKERS, SAFE_HOSTS};

pub const INIT_SCRIPT: &str = include_str!("init.js");

pub struct AdblockState {
    pub enabled: Arc<AtomicBool>,
    pub blocked_count: Arc<AtomicU64>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdblockStats {
    pub enabled: bool,
    pub blocked_count: u64,
}

fn is_hex_str(s: &str, expected_len: usize) -> bool {
    s.len() == expected_len && s.bytes().all(|b| b.is_ascii_hexdigit())
}

// Matches rotating-domain ad loader paths (Adsterra Social Bar, Popunder, Monetag)
fn is_ad_loader_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    if lower == "/pfe/current/tag.min.js" {
        return true;
    }
    let trimmed = lower.trim_start_matches('/');
    let mut parts = trimmed.split('/');
    let Some(first) = parts.next() else {
        return false;
    };
    let Some(second) = parts.next() else {
        return false;
    };
    match (parts.next(), parts.next(), parts.next()) {
        (None, None, None) => {
            // /<1-2 digits>/<32-hex>[.js]
            if (1..=2).contains(&first.len()) && first.bytes().all(|b| b.is_ascii_digit()) {
                let stem = second.strip_suffix(".js").unwrap_or(second);
                if is_hex_str(stem, 32) {
                    return true;
                }
            }
            // /<32-hex>/invoke.js
            if is_hex_str(first, 32) && second == "invoke.js" {
                return true;
            }
            // /400/<zoneId> or /401/<zoneId>
            if (first == "400" || first == "401")
                && !second.is_empty()
                && second.bytes().all(|b| b.is_ascii_digit())
            {
                return true;
            }
            // /pixel/ase, /pixel/sbe, /pixel/sbs
            first == "pixel" && matches!(second, "ase" | "sbe" | "sbs")
        }
        (Some(third), Some(fourth), None) => {
            // /<2-hex>/<2-hex>/<2-hex>/<32-hex>.js
            is_hex_str(first, 2)
                && is_hex_str(second, 2)
                && is_hex_str(third, 2)
                && fourth
                    .strip_suffix(".js")
                    .is_some_and(|stem| is_hex_str(stem, 32))
        }
        _ => false,
    }
}

#[cfg(windows)]
fn is_vast_url(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("vast") || lower.contains("vmap") || lower.contains("vpaid")
}

pub fn is_ad_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with("blob:") || trimmed.starts_with("data:") {
        return false;
    }
    let Ok(parsed) = Url::parse(trimmed) else {
        return false;
    };
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return false;
    }
    if let Some(host) = parsed.host_str() {
        let lower = host.to_ascii_lowercase();
        let clean = lower.trim_end_matches('.');
        if SAFE_HOSTS.contains(&clean) {
            return false;
        }
        if AD_DOMAIN_SUFFIXES
            .iter()
            .any(|suffix| clean == *suffix || clean.ends_with(&format!(".{suffix}")))
        {
            return true;
        }
    }
    if is_ad_loader_path(parsed.path()) {
        return true;
    }
    let path_and_query = format!(
        "{}{}",
        parsed.path().to_ascii_lowercase(),
        parsed
            .query()
            .map(|q| format!("?{}", q.to_ascii_lowercase()))
            .unwrap_or_default()
    );
    AD_PATH_MARKERS
        .iter()
        .any(|marker| path_and_query.contains(marker))
}

#[tauri::command]
pub fn set_adblock_enabled(enabled: bool, adblock: tauri::State<'_, AdblockState>) {
    adblock.enabled.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
pub fn get_adblock_stats(adblock: tauri::State<'_, AdblockState>) -> AdblockStats {
    AdblockStats {
        enabled: adblock.enabled.load(Ordering::Relaxed),
        blocked_count: adblock.blocked_count.load(Ordering::Relaxed),
    }
}

/// Sends media the player loaded to the frontend, with the headers its CDN expects.
#[cfg(windows)]
fn emit_captured_media(
    app: &tauri::AppHandle,
    request: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2WebResourceRequest,
    uri: &str,
    kind: &str,
) {
    use std::collections::HashMap;
    use tauri::Emitter;
    use webview2_com::take_pwstr;
    use windows_core::{HSTRING, PWSTR};

    let headers = unsafe { request.Headers() }.ok();
    let header = |name: &str| -> Option<String> {
        let mut value = PWSTR::null();
        unsafe { headers.as_ref()?.GetHeader(&HSTRING::from(name), &mut value) }.ok()?;
        Some(take_pwstr(value)).filter(|value| !value.is_empty())
    };
    let captured: HashMap<&str, String> = ["Referer", "Origin", "User-Agent"]
        .into_iter()
        .filter_map(|name| Some((name, header(name)?)))
        .collect();
    let _ = app.emit(
        "media-captured",
        serde_json::json!({ "url": uri, "kind": kind, "headers": captured }),
    );
}

#[cfg(windows)]
pub fn install_webview2_adblock(
    window: &tauri::WebviewWindow,
    app: tauri::AppHandle,
    enabled: Arc<AtomicBool>,
    blocked_count: Arc<AtomicU64>,
) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT,
        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL, ICoreWebView2_2, ICoreWebView2_22,
    };
    use webview2_com::{
        take_pwstr, WebResourceRequestedEventHandler, WebResourceResponseReceivedEventHandler,
    };
    use windows::Win32::UI::Shell::SHCreateMemStream;
    use windows_core::{Interface, HSTRING, PWSTR};

    let _ = window.with_webview(move |platform_webview| unsafe {
        let env = platform_webview.environment();
        let Ok(webview) = platform_webview.controller().CoreWebView2() else {
            return;
        };

        // Streams served from URLs without a media extension are only recognizable by Content-Type.
        if let Ok(webview_2) = webview.cast::<ICoreWebView2_2>() {
            let app = app.clone();
            let mut response_token = 0i64;
            let _ = webview_2.add_WebResourceResponseReceived(
                &WebResourceResponseReceivedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let request = args.Request()?;
                    let mut uri_ptr = PWSTR::null();
                    request.Uri(&mut uri_ptr)?;
                    let uri = take_pwstr(uri_ptr);
                    let mut type_ptr = PWSTR::null();
                    let content_type = args
                        .Response()?
                        .Headers()?
                        .GetHeader(&HSTRING::from("Content-Type"), &mut type_ptr)
                        .map(|_| take_pwstr(type_ptr))
                        .unwrap_or_default();
                    let kind = crate::downloads::capture_kind_from_type(&uri, &content_type);
                    // shortcut: debug-only diagnostics for issue #25, remove once capture is confirmed fixed.
                    if cfg!(debug_assertions)
                        && !["image/", "font/", "text/css", "javascript", "text/html", "json"]
                            .iter()
                            .any(|skip| content_type.contains(skip))
                    {
                        eprintln!("[capture] response {content_type:?} -> {kind:?} {uri}");
                    }
                    if let Some(kind) = kind {
                        emit_captured_media(&app, &request, &uri, kind);
                    } else if crate::downloads::is_playback_traffic(&uri, &content_type) {
                        let _ = tauri::Emitter::emit(&app, "media-playing", ());
                    }
                    Ok(())
                })),
                &mut response_token,
            );
        }

        for pattern in ["http://*", "https://*"] {
            let filter = HSTRING::from(pattern);
            match webview.cast::<ICoreWebView2_22>() {
                Ok(webview_22) => {
                    let _ = webview_22.AddWebResourceRequestedFilterWithRequestSourceKinds(
                        &filter,
                        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
                    );
                }
                Err(_) => {
                    // Without request source kinds the filter may miss iframe requests, where embeds load media.
                    if cfg!(debug_assertions) {
                        eprintln!("[capture] ICoreWebView2_22 unavailable: iframe requests may be missed");
                    }
                    let _ = webview.AddWebResourceRequestedFilter(
                        &filter,
                        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                    );
                }
            }
        }

        let mut token = 0i64;
        let _ = webview.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let request = args.Request()?;
                let mut uri_ptr = PWSTR::null();
                request.Uri(&mut uri_ptr)?;
                let uri = take_pwstr(uri_ptr);

                // Report playable media so the player can offer a native download.
                if let Some(kind) = crate::downloads::capture_kind(&uri) {
                    if cfg!(debug_assertions) {
                        eprintln!("[capture] request -> {kind} {uri}");
                    }
                    emit_captured_media(&app, &request, &uri, kind);
                }

                if !enabled.load(Ordering::Relaxed) {
                    return Ok(());
                }

                if !is_ad_url(&uri) {
                    return Ok(());
                }

                blocked_count.fetch_add(1, Ordering::Relaxed);
                let mut ctx = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
                let _ = args.ResourceContext(&mut ctx);

                // Return 200 empty JS/HTML for blocked scripts/ad-iframes so loaders do not
                // trigger onerror fallback chains to secondary rotating ad domains.
                let response = if is_vast_url(&uri) {
                    let body = b"<VAST version=\"3.0\"></VAST>";
                    let stream = SHCreateMemStream(Some(body));
                    env.CreateWebResourceResponse(
                        stream.as_ref(),
                        200,
                        &HSTRING::from("OK"),
                        &HSTRING::from(
                            "Content-Type: application/xml\r\nAccess-Control-Allow-Origin: *",
                        ),
                    )?
                } else if ctx == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT {
                    let body = b"/* blocked */";
                    let stream = SHCreateMemStream(Some(body));
                    env.CreateWebResourceResponse(
                        stream.as_ref(),
                        200,
                        &HSTRING::from("OK"),
                        &HSTRING::from(
                            "Content-Type: application/javascript\r\nAccess-Control-Allow-Origin: *",
                        ),
                    )?
                } else if ctx == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT {
                    let stream = SHCreateMemStream(Some(b""));
                    env.CreateWebResourceResponse(
                        stream.as_ref(),
                        200,
                        &HSTRING::from("OK"),
                        &HSTRING::from("Content-Type: text/html"),
                    )?
                } else {
                    env.CreateWebResourceResponse(
                        None,
                        403,
                        &HSTRING::from("Blocked"),
                        &HSTRING::from("Access-Control-Allow-Origin: *"),
                    )?
                };

                args.SetResponse(&response)?;
                Ok(())
            })),
            &mut token,
        );
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_ad_urls_and_allows_video_cdns() {
        assert!(is_ad_url("https://pubads.g.doubleclick.net/gampad/ads"));
        assert!(is_ad_url("https://cdn.popads.net/pop.js"));
        assert!(is_ad_url("https://cdn.exosrv.com/popunder.js"));
        assert!(is_ad_url("https://example.com/preroll/ad1.ts"));
        assert!(is_ad_url("https://player.example.com/vast?id=42"));
        assert!(is_ad_url("https://createlouisville.org/14/ca0843f2a5e7d293c826930890ccf5f5"));
        assert!(is_ad_url("https://tagivi.com/1/f26b4660b362dbe0d52e7283b814ea87"));
        assert!(is_ad_url("https://unknown-rotator.example/14/0123456789abcdef0123456789abcdef"));
        assert!(is_ad_url("https://unknown-rotator.example/ab/cd/ef/0123456789abcdef0123456789abcdef.js"));
        assert!(is_ad_url("https://unknown-rotator.example/0123456789abcdef0123456789abcdef/invoke.js"));
        assert!(is_ad_url("https://unknown-rotator.example/sbar.json?key=abc"));
        assert!(is_ad_url("https://unknown-rotator.example/pixel/sbe?t=1"));
        assert!(is_ad_url("https://a.cineflix.st/js/pa-YfhvAp4Y0BV8sK6K2mYZX.js"));
        assert!(!is_ad_url("https://vidfast.vc/movie/550"));
        assert!(!is_ad_url("https://vidlink.pro/script.js"));
        assert!(!is_ad_url("https://api.themoviedb.org/3/movie/550"));
        assert!(!is_ad_url("http://localhost:1420/watch?type=movie&id=550"));
        assert!(!is_ad_url("https://d1234.cloudfront.net/hls/movie/seg-1.ts"));
        assert!(!is_ad_url("blob:https://moviebai.app/abc"));
    }
}
