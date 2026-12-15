use crate::adblock::{is_ad_url, AdblockState};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, USER_AGENT};
use reqwest::redirect::Policy;
use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::OnceLock;
use std::time::Duration;
use url::Url;

const MAX_PROXY_BYTES: usize = 50 * 1024 * 1024;
const DEFAULT_USER_AGENT: &str = "Moviebai/0.1 (Tauri)";

pub fn http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .redirect(Policy::limited(5))
            .build()
            .expect("failed to build reqwest client")
    })
}

pub fn validate_proxy_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim()).map_err(|_| "Invalid proxy URL".to_string())?;
    match parsed.scheme() {
        "http" | "https" if parsed.has_host() => Ok(parsed),
        _ => Err("Proxy only allows http:// and https:// URLs".to_string()),
    }
}

pub fn build_header_map(headers: Option<HashMap<String, String>>) -> Result<HeaderMap, String> {
    let mut map = HeaderMap::new();
    map.insert(USER_AGENT, HeaderValue::from_static(DEFAULT_USER_AGENT));

    if let Some(entries) = headers {
        for (k, v) in entries {
            let lower = k.trim().to_ascii_lowercase();
            if lower.is_empty() || lower == "host" || lower == "content-length" {
                continue;
            }
            let name = HeaderName::from_bytes(lower.as_bytes())
                .map_err(|_| format!("Invalid header name: {k}"))?;
            let value = HeaderValue::from_str(v.trim())
                .map_err(|_| format!("Invalid header value for {k}"))?;
            map.insert(name, value);
        }
    }
    Ok(map)
}

async fn fetch_proxy_raw(
    url: &str,
    headers: Option<HashMap<String, String>>,
    adblock: &AdblockState,
) -> Result<Vec<u8>, String> {
    if adblock.enabled.load(Ordering::Relaxed) && is_ad_url(url) {
        adblock.blocked_count.fetch_add(1, Ordering::Relaxed);
        return Err("Blocked by built-in adblocker".to_string());
    }
    let parsed = validate_proxy_url(url)?;
    let header_map = build_header_map(headers)?;

    let mut res = http_client()
        .get(parsed)
        .headers(header_map)
        .send()
        .await
        .map_err(|e| format!("Network request failed: {e}"))?;

    if !res.status().is_success() {
        return Err(format!("Upstream returned HTTP {}", res.status().as_u16()));
    }

    if let Some(len) = res.content_length() {
        if len as usize > MAX_PROXY_BYTES {
            return Err("Response exceeds 50 MB proxy limit".to_string());
        }
    }

    let mut buf = Vec::new();
    while let Some(chunk) = res
        .chunk()
        .await
        .map_err(|e| format!("Failed reading stream: {e}"))?
    {
        if buf.len().saturating_add(chunk.len()) > MAX_PROXY_BYTES {
            return Err("Response exceeds 50 MB proxy limit".to_string());
        }
        buf.extend_from_slice(&chunk);
    }

    Ok(buf)
}

#[tauri::command]
pub async fn proxy_fetch_bytes(
    url: String,
    headers: Option<HashMap<String, String>>,
    adblock: tauri::State<'_, AdblockState>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = fetch_proxy_raw(&url, headers, &adblock).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn proxy_fetch_text(
    url: String,
    headers: Option<HashMap<String, String>>,
    adblock: tauri::State<'_, AdblockState>,
) -> Result<String, String> {
    let bytes = fetch_proxy_raw(&url, headers, &adblock).await?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_http_proxy_urls() {
        assert!(validate_proxy_url("file:///etc/passwd").is_err());
        assert!(validate_proxy_url("javascript:alert(1)").is_err());
        assert!(validate_proxy_url("not-a-url").is_err());
        assert!(validate_proxy_url("https://example.com/master.m3u8").is_ok());
        assert!(validate_proxy_url("http://192.168.1.5:8096/Items").is_ok());
    }

    #[test]
    fn sanitizes_headers_and_preserves_referer() {
        let mut raw = HashMap::new();
        raw.insert("Referer".to_string(), "https://player.example".to_string());
        raw.insert("Host".to_string(), "spoofed.example".to_string());

        let map = build_header_map(Some(raw)).expect("valid headers");
        assert_eq!(map.get("referer").unwrap(), "https://player.example");
        assert!(map.get("host").is_none());
        assert!(map.get(USER_AGENT).is_some());
    }
}
