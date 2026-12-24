use aes::cipher::{BlockDecryptMut, KeyIvInit, block_padding::Pkcs7};
use serde::Serialize;
use std::collections::HashMap;
use url::Url;

type Aes128CbcDec = cbc::Decryptor<aes::Aes128>;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Subtitle {
    pub url: String,
    pub lang: Option<String>,
    pub label: Option<String>,
    pub default: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Variant {
    pub url: String,
    pub audio: Option<String>,
    #[serde(default)]
    pub subtitles: Vec<Subtitle>,
    pub label: String,
    pub bandwidth: u64,
    pub height: u32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Key {
    pub uri: String,
    pub iv: Option<[u8; 16]>,
}

#[derive(Debug)]
pub struct Segment {
    pub url: String,
    pub key: Option<Key>,
    pub sequence: u64,
}

#[derive(Debug)]
pub struct MediaPlaylist {
    pub init: Option<String>,
    pub segments: Vec<Segment>,
}

#[derive(Debug)]
pub enum Playlist {
    Master(Vec<Variant>),
    Media(MediaPlaylist),
}

pub fn is_playlist(text: &[u8]) -> bool {
    let text = text.strip_prefix("\u{feff}".as_bytes()).unwrap_or(text);
    text.trim_ascii_start().starts_with(b"#EXTM3U")
}

/// Splits an HLS attribute list (`A=1,B="x,y"`) into key/value pairs.
fn attributes(list: &str) -> HashMap<&str, &str> {
    let mut out = HashMap::new();
    let mut rest = list;
    while let Some(eq) = rest.find('=') {
        let key = rest[..eq].trim();
        let after = &rest[eq + 1..];
        let (value, next) = match after.strip_prefix('"') {
            Some(quoted) => {
                let end = quoted.find('"').unwrap_or(quoted.len());
                (&quoted[..end], quoted.get(end + 1..).unwrap_or(""))
            }
            None => {
                let end = after.find(',').unwrap_or(after.len());
                (&after[..end], &after[end..])
            }
        };
        out.insert(key, value);
        rest = next.trim_start_matches(',');
    }
    out
}

fn parse_iv(raw: &str) -> Result<[u8; 16], String> {
    let hex = raw.trim_start_matches("0x").trim_start_matches("0X");
    u128::from_str_radix(hex, 16)
        .map(u128::to_be_bytes)
        .map_err(|_| "The stream has an invalid encryption IV.".to_string())
}

pub(super) fn label(height: u32, bandwidth: u64) -> String {
    let rate = format!("{:.1} Mbps", bandwidth as f64 / 1_000_000.0);
    match (height, bandwidth) {
        (0, 0) => "Auto".into(),
        (0, _) => rate,
        (_, 0) => format!("{height}p"),
        _ => format!("{height}p · {rate}"),
    }
}

pub fn parse(text: &str, base: &Url) -> Result<Playlist, String> {
    if !is_playlist(text.as_bytes()) {
        return Err("The source did not return an HLS playlist.".into());
    }
    let resolve = |uri: &str| {
        base.join(uri.trim())
            .map(String::from)
            .map_err(|_| format!("The playlist has an invalid URL: {uri}"))
    };
    let mut audio_groups: HashMap<String, String> = HashMap::new();
    let mut subtitle_groups: HashMap<String, Vec<Subtitle>> = HashMap::new();
    let mut default_audio: Option<String> = None;
    let mut variants = Vec::new();
    let mut pending_variant: Option<(u64, u32, Option<String>, Option<String>)> = None;
    let mut media = MediaPlaylist { init: None, segments: Vec::new() };
    let mut key: Option<Key> = None;
    let mut first_sequence = 0u64;
    let mut pending_segment = false;

    for line in text.lines().map(str::trim).filter(|line| !line.is_empty()) {
        if let Some(list) = line.strip_prefix("#EXT-X-STREAM-INF:") {
            let attrs = attributes(list);
            let bandwidth = attrs.get("BANDWIDTH").and_then(|v| v.parse().ok()).unwrap_or(0);
            let height = attrs
                .get("RESOLUTION")
                .and_then(|r| r.split(['x', 'X']).nth(1))
                .and_then(|h| h.parse().ok())
                .unwrap_or(0);
            pending_variant = Some((
                bandwidth,
                height,
                attrs.get("AUDIO").map(|g| g.to_string()),
                attrs.get("SUBTITLES").map(|g| g.to_string()),
            ));
        } else if let Some(list) = line.strip_prefix("#EXT-X-MEDIA:") {
            let attrs = attributes(list);
            match (attrs.get("TYPE"), attrs.get("GROUP-ID"), attrs.get("URI")) {
                (Some(&"AUDIO"), Some(group), Some(uri))
                    if attrs.get("DEFAULT") == Some(&"YES") || !audio_groups.contains_key(*group) =>
                {
                    let url = resolve(uri)?;
                    if attrs.get("DEFAULT") == Some(&"YES") {
                        default_audio = Some(url.clone());
                    }
                    audio_groups.insert(group.to_string(), url);
                }
                (Some(&"SUBTITLES"), Some(group), Some(uri)) => {
                    let url = resolve(uri)?;
                    let list = subtitle_groups.entry(group.to_string()).or_default();
                    if !list.iter().any(|s| s.url == url) {
                        list.push(Subtitle {
                            url,
                            lang: attrs.get("LANGUAGE").map(|s| s.to_string()),
                            label: attrs.get("NAME").map(|s| s.to_string()),
                            default: attrs.get("DEFAULT") == Some(&"YES"),
                        });
                    }
                }
                _ => {}
            }
        } else if let Some(value) = line.strip_prefix("#EXT-X-MEDIA-SEQUENCE:") {
            first_sequence = value.trim().parse().unwrap_or(0);
        } else if let Some(list) = line.strip_prefix("#EXT-X-KEY:") {
            let attrs = attributes(list);
            key = match attrs.get("METHOD").copied() {
                None | Some("NONE") => None,
                Some("AES-128") => Some(Key {
                    uri: resolve(attrs.get("URI").ok_or("The encrypted stream has no key URL.")?)?,
                    iv: attrs.get("IV").map(|iv| parse_iv(iv)).transpose()?,
                }),
                Some(method) => {
                    return Err(format!("This stream uses {method} protection and cannot be saved."));
                }
            };
        } else if let Some(list) = line.strip_prefix("#EXT-X-MAP:") {
            let attrs = attributes(list);
            if attrs.contains_key("BYTERANGE") {
                return Err("Byte-range HLS streams are not supported yet.".into());
            }
            media.init = Some(resolve(attrs.get("URI").ok_or("The stream has an invalid init segment.")?)?);
        } else if line.starts_with("#EXT-X-BYTERANGE") {
            return Err("Byte-range HLS streams are not supported yet.".into());
        } else if line.starts_with("#EXTINF") {
            pending_segment = true;
        } else if !line.starts_with('#') {
            if let Some((bandwidth, height, audio, sub_group)) = pending_variant.take() {
                let subtitles = sub_group
                    .and_then(|group| subtitle_groups.get(&group).cloned())
                    .unwrap_or_default();
                variants.push(Variant { url: resolve(line)?, audio, subtitles, label: label(height, bandwidth), bandwidth, height });
            } else if std::mem::take(&mut pending_segment) {
                let sequence = first_sequence + media.segments.len() as u64;
                media.segments.push(Segment { url: resolve(line)?, key: key.clone(), sequence });
            }
        }
    }

    if !variants.is_empty() {
        let fallback_audio = default_audio.or_else(|| {
            (audio_groups.len() == 1).then(|| audio_groups.values().next().cloned()).flatten()
        });
        let fallback_subs = (subtitle_groups.len() == 1)
            .then(|| subtitle_groups.values().next().cloned())
            .flatten()
            .unwrap_or_default();
        for variant in &mut variants {
            variant.audio = variant
                .audio
                .take()
                .and_then(|group| audio_groups.get(&group).cloned())
                .or_else(|| fallback_audio.clone());
            if variant.subtitles.is_empty() && !fallback_subs.is_empty() {
                variant.subtitles = fallback_subs.clone();
            }
        }
        variants.sort_by(|a, b| b.height.cmp(&a.height).then(b.bandwidth.cmp(&a.bandwidth)));
        return Ok(Playlist::Master(variants));
    }
    if media.segments.is_empty() {
        return Err("The playlist has no video segments.".into());
    }
    Ok(Playlist::Media(media))
}

pub fn sequence_iv(sequence: u64) -> [u8; 16] {
    u128::from(sequence).to_be_bytes()
}

pub fn decrypt(data: &[u8], key: &[u8], iv: [u8; 16]) -> Result<Vec<u8>, String> {
    let key: [u8; 16] = key.try_into().map_err(|_| "The stream key is invalid.".to_string())?;
    Aes128CbcDec::new(&key.into(), &iv.into())
        .decrypt_padded_vec_mut::<Pkcs7>(data)
        .map_err(|_| "Could not decrypt a video segment.".to_string())
}

/// Some hosts disguise MPEG-TS segments behind an image header; skip to the first TS sync run.
pub fn ts_payload(data: &[u8]) -> &[u8] {
    if data.first() == Some(&0x47) {
        return data;
    }
    (0..data.len().saturating_sub(376).min(64 * 1024))
        .find(|&i| data[i] == 0x47 && data[i + 188] == 0x47 && data[i + 376] == 0x47)
        .map_or(data, |i| &data[i..])
}

#[cfg(test)]
mod tests {
    use super::*;
    use aes::cipher::BlockEncryptMut;

    fn base() -> Url {
        Url::parse("https://cdn.example/path/master.m3u8?t=1").unwrap()
    }

    #[test]
    fn parses_quoted_attributes() {
        let attrs = attributes(r#"TYPE=AUDIO,GROUP-ID="aud,1",URI="a.m3u8",DEFAULT=YES"#);
        assert_eq!(attrs["GROUP-ID"], "aud,1");
        assert_eq!(attrs["URI"], "a.m3u8");
        assert_eq!(attrs["DEFAULT"], "YES");
    }

    #[test]
    fn parses_master_with_audio_groups() {
        let text = "#EXTM3U\n\
            #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"en\",DEFAULT=YES,URI=\"audio/en.m3u8\"\n\
            #EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",LANGUAGE=\"eng\",NAME=\"English\",DEFAULT=YES,URI=\"subs/en.m3u8\"\n\
            #EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",LANGUAGE=\"spa\",NAME=\"Spanish\",URI=\"subs/es.m3u8\"\n\
            #EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,AUDIO=\"a\",SUBTITLES=\"s\"\nlow.m3u8\n\
            #EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080\n/hd/index.m3u8\n";
        let Playlist::Master(variants) = parse(text, &base()).unwrap() else { panic!("expected master") };
        assert_eq!(variants[0].url, "https://cdn.example/hd/index.m3u8");
        assert_eq!(variants[0].audio.as_deref(), Some("https://cdn.example/path/audio/en.m3u8"));
        assert_eq!(variants[0].subtitles.len(), 2);
        assert_eq!(variants[0].subtitles[0].url, "https://cdn.example/path/subs/en.m3u8");
        assert_eq!(variants[0].subtitles[0].lang.as_deref(), Some("eng"));
        assert_eq!(variants[0].subtitles[0].label.as_deref(), Some("English"));
        assert!(variants[0].subtitles[0].default);
        assert!(!variants[0].subtitles[1].default);
        assert_eq!(variants[0].label, "1080p · 5.0 Mbps");
        assert_eq!(variants[1].audio.as_deref(), Some("https://cdn.example/path/audio/en.m3u8"));
        assert_eq!(variants[1].subtitles.len(), 2);
    }

    #[test]
    fn parses_media_with_keys_and_sequence() {
        let text = "#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:7\n\
            #EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\",IV=0x0000000000000000000000000000000A\n\
            #EXTINF:4,\nseg0.ts\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:4,\nseg1.ts\n#EXT-X-ENDLIST\n";
        let Playlist::Media(media) = parse(text, &base()).unwrap() else { panic!("expected media") };
        assert_eq!(media.segments.len(), 2);
        assert_eq!(media.segments[1].sequence, 8);
        let key = media.segments[0].key.as_ref().unwrap();
        assert_eq!(key.uri, "https://cdn.example/path/key.bin");
        assert_eq!(key.iv.unwrap()[15], 10);
        assert!(media.segments[1].key.is_none());
    }

    #[test]
    fn rejects_sample_aes_and_non_playlists() {
        assert!(parse("#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"k\"\n", &base()).is_err());
        assert!(parse("<html>", &base()).is_err());
    }

    #[test]
    fn decrypts_aes_128_cbc() {
        let (key, iv) = ([7u8; 16], sequence_iv(3));
        let plain = b"transport stream bytes".to_vec();
        let encrypted = cbc::Encryptor::<aes::Aes128>::new(&key.into(), &iv.into())
            .encrypt_padded_vec_mut::<Pkcs7>(&plain);
        assert_eq!(decrypt(&encrypted, &key, iv).unwrap(), plain);
    }

    #[test]
    fn strips_disguised_ts_prefix() {
        let mut data = b"\x89PNG fake header".to_vec();
        let start = data.len();
        data.extend(std::iter::repeat_n([0x47u8; 1].into_iter().chain([0u8; 187]), 3).flatten());
        assert_eq!(ts_payload(&data).len(), data.len() - start);
    }
}
