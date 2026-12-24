//! MPEG-DASH manifests: lists qualities and expands one representation into a segment list
//! that the HLS segment downloader can fetch unchanged.
//!
//! Supports static, single-period, unprotected manifests that use `SegmentTemplate`
//! (with `SegmentTimeline` or a fixed `duration`). That covers the embed servers we capture.

use super::hls::{self, MediaPlaylist, Segment, Variant};
use roxmltree::{Document, Node};
use url::Url;

/// Upper bound on expanded segments, so a hostile manifest cannot exhaust memory.
const MAX_SEGMENTS: u64 = 100_000;

pub fn is_manifest(head: &[u8]) -> bool {
    head[..head.len().min(4096)].windows(4).any(|window| window == b"<MPD")
}

fn child<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    node.children().find(|child| child.is_element() && child.tag_name().name() == name)
}

fn children<'a, 'i>(node: Node<'a, 'i>, name: &'a str) -> impl Iterator<Item = Node<'a, 'i>> + 'a {
    node.children().filter(move |child| child.is_element() && child.tag_name().name() == name)
}

fn number<T: std::str::FromStr>(node: Node, name: &str) -> Option<T> {
    node.attribute(name)?.trim().parse().ok()
}

/// Resolves the `BaseURL` of `node`, if any, against `base`.
fn join_base(node: Node, base: &Url) -> Result<Url, String> {
    match child(node, "BaseURL").and_then(|node| node.text()) {
        Some(text) => base.join(text.trim()).map_err(|_| "The DASH manifest has an invalid BaseURL.".to_string()),
        None => Ok(base.clone()),
    }
}

/// Parses an ISO 8601 duration such as `PT46M45.0S` or `P1DT2H` into seconds.
fn parse_duration(raw: &str) -> Option<f64> {
    let rest = raw.trim().strip_prefix('P')?;
    let (date, time) = rest.split_once('T').unwrap_or((rest, ""));
    let mut seconds = 0.0;
    for (part, units) in [(date, &[('D', 86_400.0)][..]), (time, &[('H', 3_600.0), ('M', 60.0), ('S', 1.0)][..])] {
        let mut value = String::new();
        for c in part.chars() {
            match units.iter().find(|(unit, _)| *unit == c) {
                Some((_, scale)) => seconds += std::mem::take(&mut value).parse::<f64>().ok()? * scale,
                None => value.push(c),
            }
        }
        if !value.is_empty() {
            return None;
        }
    }
    Some(seconds)
}

/// Expands `$RepresentationID$`, `$Number%05d$`, `$Time$`, `$Bandwidth$` and `$$`.
fn fill(template: &str, id: &str, bandwidth: u64, number: u64, time: u64) -> String {
    let mut out = String::with_capacity(template.len() + 16);
    for (index, part) in template.split('$').enumerate() {
        if index % 2 == 0 {
            out.push_str(part);
            continue;
        }
        let (name, width) = match part.split_once('%') {
            Some((name, format)) => (name, format.trim_end_matches('d').parse().unwrap_or(0)),
            None => (part, 0),
        };
        let value = match name {
            "" => "$".to_string(),
            "RepresentationID" => id.to_string(),
            "Number" => format!("{number:0width$}"),
            "Time" => format!("{time:0width$}"),
            "Bandwidth" => format!("{bandwidth:0width$}"),
            _ => format!("${part}$"),
        };
        out.push_str(&value);
    }
    out
}

fn content_type(set: Node, rep: Node) -> &'static str {
    let declared = set.attribute("contentType").unwrap_or("");
    let mime = rep.attribute("mimeType").or(set.attribute("mimeType")).unwrap_or("");
    if declared == "video" || mime.starts_with("video/") {
        "video"
    } else if declared == "audio" || mime.starts_with("audio/") {
        "audio"
    } else {
        ""
    }
}

/// The single period of a static, unprotected manifest.
fn period<'a, 'i>(doc: &'a Document<'i>) -> Result<Node<'a, 'i>, String> {
    let mpd = doc.root_element();
    if mpd.tag_name().name() != "MPD" {
        return Err("The source did not return a DASH manifest.".into());
    }
    if mpd.attribute("type") == Some("dynamic") {
        return Err("Live streams cannot be saved.".into());
    }
    if mpd.descendants().any(|node| node.tag_name().name() == "ContentProtection") {
        return Err("This stream is DRM-protected and cannot be saved.".into());
    }
    let mut periods = children(mpd, "Period");
    let period = periods.next().ok_or("The DASH manifest has no content.")?;
    if periods.next().is_some() {
        return Err("Multi-part DASH streams are not supported yet.".into());
    }
    Ok(period)
}

fn representations<'a, 'i>(period: Node<'a, 'i>) -> impl Iterator<Item = (Node<'a, 'i>, Node<'a, 'i>)> + 'a {
    children(period, "AdaptationSet").flat_map(|set| children(set, "Representation").map(move |rep| (set, rep)))
}

fn with_fragment(base: &Url, id: &str) -> String {
    let mut url = base.clone();
    url.set_fragment(Some(id));
    url.into()
}

/// Video qualities, best first. Each variant URL is the manifest URL with the representation id as fragment.
pub fn variants(text: &str, base: &Url) -> Result<Vec<Variant>, String> {
    let doc = Document::parse(text).map_err(|_| "The DASH manifest could not be read.".to_string())?;
    let period = period(&doc)?;
    // Players default to the first audio set; take its highest bitrate.
    let audio = children(period, "AdaptationSet")
        .find(|set| children(*set, "Representation").any(|rep| content_type(*set, rep) == "audio"))
        .and_then(|set| children(set, "Representation").max_by_key(|rep| number::<u64>(*rep, "bandwidth").unwrap_or(0)))
        .and_then(|rep| rep.attribute("id"))
        .map(|id| with_fragment(base, id));
    let mut variants: Vec<Variant> = representations(period)
        .filter(|(set, rep)| content_type(*set, *rep) == "video")
        .filter_map(|(set, rep)| {
            let height = number(rep, "height").or(number(set, "height")).unwrap_or(0);
            let bandwidth = number(rep, "bandwidth").unwrap_or(0);
            Some(Variant {
                url: with_fragment(base, rep.attribute("id")?),
                audio: audio.clone(),
                subtitles: Vec::new(),
                label: hls::label(height, bandwidth),
                bandwidth,
                height,
            })
        })
        .collect();
    if variants.is_empty() {
        return Err("The DASH manifest has no video.".into());
    }
    variants.sort_by(|a, b| b.height.cmp(&a.height).then(b.bandwidth.cmp(&a.bandwidth)));
    Ok(variants)
}

/// Segment list of the representation named `id`, with URLs resolved against `base`.
pub fn media(text: &str, base: &Url, id: &str) -> Result<MediaPlaylist, String> {
    let doc = Document::parse(text).map_err(|_| "The DASH manifest could not be read.".to_string())?;
    let period = period(&doc)?;
    let (set, rep) = representations(period)
        .find(|(_, rep)| rep.attribute("id") == Some(id))
        .ok_or("The selected quality is no longer in the stream. Play the title again, then retry.")?;
    let base = [doc.root_element(), period, set, rep].into_iter().try_fold(base.clone(), |base, node| join_base(node, &base))?;

    // A representation's SegmentTemplate overrides the set's, attribute by attribute.
    let templates: Vec<Node> = [rep, set, period].into_iter().filter_map(|node| child(node, "SegmentTemplate")).collect();
    if templates.is_empty() {
        return Err("This DASH stream layout is not supported yet.".into());
    }
    let attr = |name: &str| templates.iter().find_map(|node| node.attribute(name));
    let int = |name: &str, default: u64| attr(name).and_then(|value| value.trim().parse().ok()).unwrap_or(default);
    let bandwidth = number(rep, "bandwidth").unwrap_or(0);
    let resolve = |template: &str, number: u64, time: u64| {
        base.join(&fill(template, id, bandwidth, number, time))
            .map(String::from)
            .map_err(|_| "The DASH manifest has an invalid segment URL.".to_string())
    };
    let init = attr("initialization").ok_or("This DASH stream layout is not supported yet.")?;
    let media = attr("media").ok_or("This DASH stream layout is not supported yet.")?;
    let timescale = int("timescale", 1).max(1);
    let start = int("startNumber", 1);
    let total = parse_duration(doc.root_element().attribute("mediaPresentationDuration").unwrap_or(""))
        .or_else(|| parse_duration(period.attribute("duration").unwrap_or("")))
        .map(|seconds| (seconds * timescale as f64) as u64);

    // (number, start time) of every segment.
    let mut times = Vec::new();
    if let Some(timeline) = templates.iter().find_map(|node| child(*node, "SegmentTimeline")) {
        let mut time = 0u64;
        for s in children(timeline, "S") {
            time = number(s, "t").unwrap_or(time);
            let duration: u64 = number(s, "d").filter(|&d| d > 0).ok_or("The DASH manifest has an invalid timeline.")?;
            let repeat: i64 = number(s, "r").unwrap_or(0);
            // r="-1" repeats until the end of the presentation.
            let count = if repeat < 0 {
                total.ok_or("The DASH manifest has an invalid timeline.")?.saturating_sub(time).div_ceil(duration)
            } else {
                repeat as u64 + 1
            };
            for _ in 0..count {
                if times.len() as u64 >= MAX_SEGMENTS {
                    return Err("The DASH stream has too many segments.".into());
                }
                times.push((start + times.len() as u64, time));
                time += duration;
            }
        }
    } else {
        let duration = int("duration", 0);
        let total = total.ok_or("The DASH manifest has no duration.")?;
        if duration == 0 || total.div_ceil(duration) > MAX_SEGMENTS {
            return Err("This DASH stream layout is not supported yet.".into());
        }
        times.extend((0..total.div_ceil(duration)).map(|index| (start + index, index * duration)));
    }
    if times.is_empty() {
        return Err("The DASH stream has no segments.".into());
    }
    let segments = times
        .into_iter()
        .map(|(number, time)| Ok(Segment { url: resolve(media, number, time)?, key: None, sequence: number }))
        .collect::<Result<_, String>>()?;
    Ok(MediaPlaylist { init: Some(resolve(init, 0, 0)?), segments })
}

#[cfg(test)]
mod tests {
    use super::*;

    const MANIFEST: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT0M20.0S">
  <Period id="0" start="PT0.0S">
    <AdaptationSet id="0" contentType="video">
      <Representation id="0" mimeType="video/mp4" bandwidth="350000" width="848" height="480">
        <SegmentTemplate timescale="10" initialization="/dash/init-$RepresentationID$.m4s?sc=a&amp;b=1" media="/dash/chunk-$RepresentationID$-$Number%05d$.m4s?sc=a" startNumber="1">
          <SegmentTimeline><S t="0" d="50" r="1" /><S d="40" /><S d="60" /></SegmentTimeline>
        </SegmentTemplate>
      </Representation>
      <Representation id="2" mimeType="video/mp4" bandwidth="900000" height="720">
        <SegmentTemplate timescale="1" duration="6" initialization="v720/init.mp4" media="v720/$Time$.m4s" />
      </Representation>
    </AdaptationSet>
    <AdaptationSet id="1" contentType="audio">
      <Representation id="1" mimeType="audio/mp4" bandwidth="128000" />
      <SegmentTemplate initialization="a/init.mp4" media="a/$Number$.m4s" duration="10" />
    </AdaptationSet>
  </Period>
</MPD>"#;

    fn base() -> Url {
        Url::parse("https://cdn.example/sacdn/dash/index_web.mpd?host=x").unwrap()
    }

    #[test]
    fn lists_video_variants_with_audio() {
        assert!(is_manifest(MANIFEST.as_bytes()));
        assert!(!is_manifest(b"#EXTM3U"));
        let variants = variants(MANIFEST, &base()).unwrap();
        assert_eq!(variants.iter().map(|v| v.height).collect::<Vec<_>>(), [720, 480]);
        assert_eq!(variants[1].url, "https://cdn.example/sacdn/dash/index_web.mpd?host=x#0");
        assert_eq!(variants[1].audio.as_deref(), Some("https://cdn.example/sacdn/dash/index_web.mpd?host=x#1"));
    }

    #[test]
    fn expands_segment_timeline() {
        let media = media(MANIFEST, &base(), "0").unwrap();
        assert_eq!(media.init.as_deref(), Some("https://cdn.example/dash/init-0.m4s?sc=a&b=1"));
        let urls: Vec<_> = media.segments.iter().map(|s| s.url.as_str()).collect();
        assert_eq!(urls.len(), 4);
        assert_eq!(urls[0], "https://cdn.example/dash/chunk-0-00001.m4s?sc=a");
        assert_eq!(urls[3], "https://cdn.example/dash/chunk-0-00004.m4s?sc=a");
    }

    #[test]
    fn expands_fixed_duration_and_inherited_template() {
        let video = media(MANIFEST, &base(), "2").unwrap();
        let times: Vec<_> = video.segments.iter().map(|s| s.url.rsplit('/').next().unwrap()).collect();
        assert_eq!(times, ["0.m4s", "6.m4s", "12.m4s", "18.m4s"]);
        let audio = media(MANIFEST, &base(), "1").unwrap();
        assert_eq!(audio.segments.len(), 2);
        assert_eq!(audio.segments[1].url, "https://cdn.example/sacdn/dash/a/2.m4s");
    }

    #[test]
    fn rejects_protected_and_live_streams() {
        let drm = MANIFEST.replace("<AdaptationSet id=\"0\" contentType=\"video\">", "<AdaptationSet id=\"0\" contentType=\"video\"><ContentProtection schemeIdUri=\"x\" />");
        assert!(variants(&drm, &base()).unwrap_err().contains("DRM"));
        let live = MANIFEST.replace("type=\"static\"", "type=\"dynamic\"");
        assert!(variants(&live, &base()).unwrap_err().contains("Live"));
    }

    #[test]
    fn parses_durations_and_templates() {
        assert_eq!(parse_duration("PT46M45.0S"), Some(2805.0));
        assert_eq!(parse_duration("P1DT1H"), Some(90_000.0));
        assert_eq!(parse_duration("garbage"), None);
        assert_eq!(fill("$RepresentationID$/$Number%03d$-$Time$$$x", "v", 0, 7, 99), "v/007-99$x");
    }
}
