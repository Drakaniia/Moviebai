use std::path::{Path, PathBuf};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};

/// Subtitle track to embed as an ISO BMFF `tx3g` (`mov_text`) track.
#[derive(Clone, Debug)]
pub struct SubtitleTrackInput {
    pub path: PathBuf,
    pub lang: String,
    pub label: String,
    pub default: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cue {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
}

/// Normalizes a language tag to a 3-letter lowercase ISO 639-2 code for MP4/ffmpeg.
pub fn normalize_lang(raw: Option<&str>) -> String {
    let s = raw.unwrap_or("").trim().to_ascii_lowercase();
    let base = s.split(['-', '_']).next().unwrap_or("");
    if base.len() == 3 && base.bytes().all(|b| b.is_ascii_lowercase()) {
        return base.to_string();
    }
    match base {
        "en" => "eng",
        "es" => "spa",
        "fr" => "fre",
        "de" => "ger",
        "it" => "ita",
        "pt" => "por",
        "nl" => "dut",
        "pl" => "pol",
        "ru" => "rus",
        "uk" => "ukr",
        "tr" => "tur",
        "el" => "gre",
        "ro" => "rum",
        "hu" => "hun",
        "cs" => "cze",
        "sv" => "swe",
        "da" => "dan",
        "fi" => "fin",
        "no" | "nb" | "nn" => "nor",
        "ar" => "ara",
        "he" => "heb",
        "fa" => "per",
        "hi" => "hin",
        "id" => "ind",
        "ms" => "may",
        "tl" | "fil" => "tgl",
        "vi" => "vie",
        "th" => "tha",
        "zh" => "chi",
        "ja" => "jpn",
        "ko" => "kor",
        _ => "und",
    }
    .to_string()
}

fn parse_timestamp_ms(stamp: &str) -> Option<u64> {
    let stamp = stamp.trim().replace(',', ".");
    let (hms, ms_str) = match stamp.split_once('.') {
        Some((l, r)) => (l, r),
        None => (stamp.as_str(), "0"),
    };
    let mut parts = hms.split(':').rev();
    let secs: u64 = parts.next()?.parse().ok()?;
    let mins: u64 = parts.next()?.parse().ok()?;
    let hours: u64 = parts.next().map_or(Ok(0), str::parse).ok()?;
    if parts.next().is_some() {
        return None;
    }
    let ms_digits: String = ms_str.chars().take(3).collect();
    let ms_val: u64 = if ms_digits.is_empty() { 0 } else { ms_digits.parse().ok()? };
    let scale = match ms_digits.len() {
        0 => 1,
        1 => 100,
        2 => 10,
        _ => 1,
    };
    Some(((hours * 3600 + mins * 60 + secs) * 1000) + ms_val * scale)
}

fn strip_cue_markup(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_angle = false;
    let mut in_brace = false;
    for ch in raw.chars() {
        match ch {
            '<' => in_angle = true,
            '>' if in_angle => in_angle = false,
            '{' => in_brace = true,
            '}' if in_brace => in_brace = false,
            _ if !in_angle && !in_brace => out.push(ch),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
        .trim()
        .to_string()
}

/// Parses SRT or WebVTT bytes into sorted, non-overlapping cues suitable for `tx3g`.
pub fn parse_subtitles(raw: &[u8]) -> Vec<Cue> {
    let text = String::from_utf8_lossy(raw);
    let cleaned = text
        .strip_prefix('\u{feff}')
        .unwrap_or(&text)
        .replace("\r\n", "\n")
        .replace('\r', "\n");

    let mut cues = Vec::new();
    for block in cleaned.split("\n\n") {
        let lines: Vec<&str> = block.lines().collect();
        let Some(time_idx) = lines.iter().position(|line| line.contains("-->")) else {
            continue;
        };
        let header_check = lines[0].trim();
        if time_idx == 0 && (header_check.starts_with("NOTE") || header_check.starts_with("STYLE") || header_check.starts_with("REGION")) {
            continue;
        }
        let Some((start_raw, rest)) = lines[time_idx].split_once("-->") else {
            continue;
        };
        let end_raw = rest.split_whitespace().next().unwrap_or("");
        let (Some(start_ms), Some(end_ms)) = (parse_timestamp_ms(start_raw), parse_timestamp_ms(end_raw)) else {
            continue;
        };
        if end_ms <= start_ms {
            continue;
        }
        let body = strip_cue_markup(&lines[time_idx + 1..].join("\n"));
        if !body.is_empty() {
            cues.push(Cue { start_ms, end_ms, text: body });
        }
    }
    cues.sort_by_key(|c| (c.start_ms, c.end_ms));
    cues
}

/// Converts a single WebVTT/SRT file or concatenated HLS WebVTT segments into clean WebVTT text.
pub fn merge_vtt_segments(segments: &[Vec<u8>]) -> Vec<u8> {
    let mut cues = Vec::new();
    for seg in segments {
        cues.extend(parse_subtitles(seg));
    }
    cues.sort_by_key(|c| (c.start_ms, c.end_ms));
    cues.dedup();
    let mut out = String::from("WEBVTT\n\n");
    for cue in cues {
        let fmt = |ms: u64| {
            let h = ms / 3_600_000;
            let m = (ms % 3_600_000) / 60_000;
            let s = (ms % 60_000) / 1000;
            let rem = ms % 1000;
            format!("{h:02}:{m:02}:{s:02}.{rem:03}")
        };
        out.push_str(&format!("{} --> {}\n{}\n\n", fmt(cue.start_ms), fmt(cue.end_ms), cue.text));
    }
    out.into_bytes()
}

struct Tx3gSample {
    duration_ms: u32,
    bytes: Vec<u8>,
}

fn truncate_utf8(s: &str, max_bytes: usize) -> &str {
    if s.len() <= max_bytes {
        return s;
    }
    let mut end = max_bytes;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    &s[..end]
}

fn encode_tx3g_sample(text: &str) -> Vec<u8> {
    let clipped = truncate_utf8(text, u16::MAX as usize);
    let len = clipped.len() as u16;
    let mut out = Vec::with_capacity(2 + clipped.len());
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(clipped.as_bytes());
    out
}

fn build_tx3g_samples(cues: &[Cue], total_duration_ms: u64) -> Vec<Tx3gSample> {
    let mut samples = Vec::new();
    let mut cursor = 0u64;

    let push_gap = |samples: &mut Vec<Tx3gSample>, start: u64, end: u64| {
        let mut remaining = end.saturating_sub(start);
        while remaining > 0 {
            let step = remaining.min(u32::MAX as u64) as u32;
            samples.push(Tx3gSample { duration_ms: step, bytes: vec![0, 0] });
            remaining -= step as u64;
        }
    };

    for (idx, cue) in cues.iter().enumerate() {
        let start = cue.start_ms.max(cursor);
        let next_start = cues.get(idx + 1).map_or(cue.end_ms, |n| n.start_ms);
        let end = cue.end_ms.min(next_start.max(start));
        if end <= start {
            continue;
        }
        if start > cursor {
            push_gap(&mut samples, cursor, start);
        }
        let dur = (end - start).min(u32::MAX as u64) as u32;
        samples.push(Tx3gSample { duration_ms: dur, bytes: encode_tx3g_sample(&cue.text) });
        cursor = start + dur as u64;
    }

    if total_duration_ms > cursor {
        push_gap(&mut samples, cursor, total_duration_ms);
    }
    if samples.is_empty() {
        push_gap(&mut samples, 0, total_duration_ms.max(1000));
    }
    samples
}

fn write_box(box_type: &[u8; 4], payload: &[u8]) -> Vec<u8> {
    let total = 8 + payload.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(&(total as u32).to_be_bytes());
    out.extend_from_slice(box_type);
    out.extend_from_slice(payload);
    out
}

fn write_full_box(box_type: &[u8; 4], version: u8, flags: u32, body: &[u8]) -> Vec<u8> {
    let mut payload = Vec::with_capacity(4 + body.len());
    payload.push(version);
    payload.extend_from_slice(&flags.to_be_bytes()[1..4]);
    payload.extend_from_slice(body);
    write_box(box_type, &payload)
}

fn pack_iso_lang(lang: &str) -> u16 {
    let b = lang.as_bytes();
    if b.len() == 3 && b.iter().all(|c| (b'a'..=b'z').contains(c)) {
        (((b[0] - 0x60) as u16) << 10) | (((b[1] - 0x60) as u16) << 5) | ((b[2] - 0x60) as u16)
    } else {
        // "und"
        (((b'u' - 0x60) as u16) << 10) | (((b'n' - 0x60) as u16) << 5) | ((b'd' - 0x60) as u16)
    }
}

struct BuiltTrack {
    trak: Vec<u8>,
    chunk_data: Vec<u8>,
    /// Offset inside `trak` pointing to the `stco` (4-byte) or `co64` (8-byte) single entry value.
    chunk_offset_pos: usize,
    chunk_offset_is_64: bool,
}

fn build_subtitle_track(
    track_id: u32,
    lang: &str,
    label: &str,
    default: bool,
    movie_timescale: u32,
    movie_duration: u64,
    total_duration_ms: u64,
    video_width: u32,
    video_height: u32,
    cues: &[Cue],
) -> BuiltTrack {
    let samples = build_tx3g_samples(cues, total_duration_ms);
    let mut chunk_data = Vec::new();
    let mut sample_sizes = Vec::with_capacity(samples.len());
    let mut stts_runs: Vec<(u32, u32)> = Vec::new();
    let mut track_dur_ms = 0u64;

    for sample in &samples {
        track_dur_ms += sample.duration_ms as u64;
        sample_sizes.push(sample.bytes.len() as u32);
        chunk_data.extend_from_slice(&sample.bytes);
        if let Some(last) = stts_runs.last_mut() && last.1 == sample.duration_ms {
            last.0 += 1;
        } else {
            stts_runs.push((1, sample.duration_ms));
        }
    }

    let width_fixed = video_width << 16;
    let sub_h = if video_height > 0 { (video_height / 6).max(60) } else { 0 };
    let height_fixed = sub_h << 16;

    // tkhd (version 0): flags 3 = enabled | in_movie (default ON), flags 2 = in_movie only (toggleable OFF).
    let tkhd_flags = if default { 0x000003 } else { 0x000002 };
    let mut tkhd_body = Vec::with_capacity(80);
    tkhd_body.extend_from_slice(&0u32.to_be_bytes()); // creation_time
    tkhd_body.extend_from_slice(&0u32.to_be_bytes()); // modification_time
    tkhd_body.extend_from_slice(&track_id.to_be_bytes());
    tkhd_body.extend_from_slice(&0u32.to_be_bytes()); // reserved
    let tkhd_dur = movie_duration.min(u32::MAX as u64) as u32;
    let _ = movie_timescale;
    tkhd_body.extend_from_slice(&tkhd_dur.to_be_bytes());
    tkhd_body.extend_from_slice(&[0u8; 8]); // reserved
    tkhd_body.extend_from_slice(&0i16.to_be_bytes()); // layer
    tkhd_body.extend_from_slice(&2u16.to_be_bytes()); // alternate_group (subtitle group)
    tkhd_body.extend_from_slice(&0u16.to_be_bytes()); // volume
    tkhd_body.extend_from_slice(&0u16.to_be_bytes()); // reserved
    for v in [0x0001_0000u32, 0, 0, 0, 0x0001_0000, 0, 0, 0, 0x4000_0000] {
        tkhd_body.extend_from_slice(&v.to_be_bytes());
    }
    tkhd_body.extend_from_slice(&width_fixed.to_be_bytes());
    tkhd_body.extend_from_slice(&height_fixed.to_be_bytes());
    let tkhd = write_full_box(b"tkhd", 0, tkhd_flags, &tkhd_body);

    // mdhd (version 0, timescale 1000 ms)
    let mut mdhd_body = Vec::with_capacity(20);
    mdhd_body.extend_from_slice(&0u32.to_be_bytes()); // creation
    mdhd_body.extend_from_slice(&0u32.to_be_bytes()); // modification
    mdhd_body.extend_from_slice(&1000u32.to_be_bytes()); // timescale
    mdhd_body.extend_from_slice(&(track_dur_ms.min(u32::MAX as u64) as u32).to_be_bytes());
    mdhd_body.extend_from_slice(&pack_iso_lang(lang).to_be_bytes());
    mdhd_body.extend_from_slice(&0u16.to_be_bytes()); // pre_defined
    let mdhd = write_full_box(b"mdhd", 0, 0, &mdhd_body);

    // hdlr (sbtl)
    let mut hdlr_body = Vec::new();
    hdlr_body.extend_from_slice(&0u32.to_be_bytes()); // pre_defined
    hdlr_body.extend_from_slice(b"sbtl");
    hdlr_body.extend_from_slice(&[0u8; 12]); // reserved
    hdlr_body.extend_from_slice(b"SubtitleHandler\0");
    let hdlr = write_full_box(b"hdlr", 0, 0, &hdlr_body);

    // nmhd + dinf
    let nmhd = write_full_box(b"nmhd", 0, 0, &[]);
    let url_box = write_full_box(b"url ", 0, 1, &[]);
    let mut dref_body = Vec::with_capacity(4 + url_box.len());
    dref_body.extend_from_slice(&1u32.to_be_bytes());
    dref_body.extend_from_slice(&url_box);
    let dinf = write_box(b"dinf", &write_full_box(b"dref", 0, 0, &dref_body));

    // tx3g sample entry inside stsd
    let mut ftab_payload = Vec::new();
    ftab_payload.extend_from_slice(&1u16.to_be_bytes()); // entry_count
    ftab_payload.extend_from_slice(&1u16.to_be_bytes()); // font_id
    let font_name = b"Serif";
    ftab_payload.push(font_name.len() as u8);
    ftab_payload.extend_from_slice(font_name);
    let ftab = write_box(b"ftab", &ftab_payload);

    let mut tx3g_payload = Vec::new();
    tx3g_payload.extend_from_slice(&[0u8; 6]); // reserved
    tx3g_payload.extend_from_slice(&1u16.to_be_bytes()); // data_reference_index
    tx3g_payload.extend_from_slice(&0u32.to_be_bytes()); // displayFlags (0 = toggleable, not forced)
    tx3g_payload.push(1); // horizontal_justification: center
    tx3g_payload.push(0xFF); // vertical_justification: bottom (-1)
    tx3g_payload.extend_from_slice(&[0, 0, 0, 0]); // bg_color_rgba
    tx3g_payload.extend_from_slice(&[0u8; 8]); // default_text_box (top, left, bottom, right)
    tx3g_payload.extend_from_slice(&[0u8; 4]); // start_char, end_char
    tx3g_payload.extend_from_slice(&1u16.to_be_bytes()); // font_id
    tx3g_payload.push(0); // font_face
    tx3g_payload.push(18); // font_size
    tx3g_payload.extend_from_slice(&[255, 255, 255, 255]); // fg_color_rgba
    tx3g_payload.extend_from_slice(&ftab);
    let tx3g = write_box(b"tx3g", &tx3g_payload);

    let mut stsd_body = Vec::with_capacity(4 + tx3g.len());
    stsd_body.extend_from_slice(&1u32.to_be_bytes());
    stsd_body.extend_from_slice(&tx3g);
    let stsd = write_full_box(b"stsd", 0, 0, &stsd_body);

    // stts
    let mut stts_body = Vec::with_capacity(4 + stts_runs.len() * 8);
    stts_body.extend_from_slice(&(stts_runs.len() as u32).to_be_bytes());
    for (count, delta) in stts_runs {
        stts_body.extend_from_slice(&count.to_be_bytes());
        stts_body.extend_from_slice(&delta.to_be_bytes());
    }
    let stts = write_full_box(b"stts", 0, 0, &stts_body);

    // stsc (all samples in 1 chunk)
    let mut stsc_body = Vec::with_capacity(16);
    stsc_body.extend_from_slice(&1u32.to_be_bytes());
    stsc_body.extend_from_slice(&1u32.to_be_bytes()); // first_chunk
    stsc_body.extend_from_slice(&(samples.len() as u32).to_be_bytes()); // samples_per_chunk
    stsc_body.extend_from_slice(&1u32.to_be_bytes()); // sample_description_index
    let stsc = write_full_box(b"stsc", 0, 0, &stsc_body);

    // stsz
    let mut stsz_body = Vec::with_capacity(8 + sample_sizes.len() * 4);
    stsz_body.extend_from_slice(&0u32.to_be_bytes()); // variable sample_size
    stsz_body.extend_from_slice(&(sample_sizes.len() as u32).to_be_bytes());
    for sz in sample_sizes {
        stsz_body.extend_from_slice(&sz.to_be_bytes());
    }
    let stsz = write_full_box(b"stsz", 0, 0, &stsz_body);

    // Always use co64 so offsets never overflow on >4 GB files and patching is fixed-width (8 bytes).
    let mut co64_body = Vec::with_capacity(12);
    co64_body.extend_from_slice(&1u32.to_be_bytes());
    co64_body.extend_from_slice(&0u64.to_be_bytes()); // patched later
    let co64 = write_full_box(b"co64", 0, 0, &co64_body);
    let co64_val_in_co64 = 8 + 4 + 4; // header + version/flags + entry_count

    let mut stbl_payload = Vec::new();
    stbl_payload.extend_from_slice(&stsd);
    stbl_payload.extend_from_slice(&stts);
    stbl_payload.extend_from_slice(&stsc);
    stbl_payload.extend_from_slice(&stsz);
    let co64_val_in_stbl = 8 + stbl_payload.len() + co64_val_in_co64;
    stbl_payload.extend_from_slice(&co64);
    let stbl = write_box(b"stbl", &stbl_payload);

    let mut minf_payload = Vec::new();
    minf_payload.extend_from_slice(&nmhd);
    minf_payload.extend_from_slice(&dinf);
    let co64_val_in_minf = 8 + minf_payload.len() + co64_val_in_stbl;
    minf_payload.extend_from_slice(&stbl);
    let minf = write_box(b"minf", &minf_payload);

    let mut mdia_payload = Vec::new();
    mdia_payload.extend_from_slice(&mdhd);
    mdia_payload.extend_from_slice(&hdlr);
    let co64_val_in_mdia = 8 + mdia_payload.len() + co64_val_in_minf;
    mdia_payload.extend_from_slice(&minf);
    let mdia = write_box(b"mdia", &mdia_payload);

    let mut trak_payload = Vec::new();
    trak_payload.extend_from_slice(&tkhd);
    let chunk_offset_pos = 8 + trak_payload.len() + co64_val_in_mdia;
    trak_payload.extend_from_slice(&mdia);
    if !label.trim().is_empty() {
        let name_box = write_box(b"name", label.trim().as_bytes());
        let udta = write_box(b"udta", &name_box);
        trak_payload.extend_from_slice(&udta);
    }

    BuiltTrack {
        trak: write_box(b"trak", &trak_payload),
        chunk_data,
        chunk_offset_pos,
        chunk_offset_is_64: true,
    }
}

struct BoxSpan {
    kind: [u8; 4],
    offset: u64,
    header_len: usize,
    total_len: u64,
}

fn read_u32(slice: &[u8], off: usize) -> Option<u32> {
    Some(u32::from_be_bytes(slice.get(off..off + 4)?.try_into().ok()?))
}

fn read_u64(slice: &[u8], off: usize) -> Option<u64> {
    Some(u64::from_be_bytes(slice.get(off..off + 8)?.try_into().ok()?))
}

fn parse_child_boxes(data: &[u8]) -> Result<Vec<BoxSpan>, String> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while pos + 8 <= data.len() {
        let size32 = read_u32(data, pos).ok_or("Truncated MP4 box header.")?;
        let kind: [u8; 4] = data[pos + 4..pos + 8].try_into().unwrap();
        let (header_len, total_len) = match size32 {
            0 => (8, (data.len() - pos) as u64),
            1 => {
                let size64 = read_u64(data, pos + 8).ok_or("Truncated 64-bit MP4 box header.")?;
                if size64 < 16 {
                    return Err("Invalid 64-bit MP4 box size.".into());
                }
                (16, size64)
            }
            n if n < 8 => return Err("Invalid MP4 box size.".into()),
            n => (8, n as u64),
        };
        if pos as u64 + total_len > data.len() as u64 {
            return Err("MP4 box extends past parent boundary.".into());
        }
        out.push(BoxSpan { kind, offset: pos as u64, header_len, total_len });
        pos += total_len as usize;
    }
    Ok(out)
}

struct MovieMeta {
    timescale: u32,
    duration: u64,
    next_track_id: u32,
    mvhd_next_track_id_pos: usize,
    video_width: u32,
    video_height: u32,
}

fn inspect_moov(moov_payload: &[u8]) -> Result<MovieMeta, String> {
    let children = parse_child_boxes(moov_payload)?;
    let mvhd = children.iter().find(|b| &b.kind == b"mvhd").ok_or("MP4 is missing mvhd box.")?;
    let mvhd_start = mvhd.offset as usize + mvhd.header_len;
    let mvhd_body = &moov_payload[mvhd_start..(mvhd.offset + mvhd.total_len) as usize];
    let version = *mvhd_body.first().ok_or("Truncated mvhd box.")?;
    let (timescale, duration, next_id_rel) = if version == 1 {
        (
            read_u32(mvhd_body, 20).ok_or("Truncated mvhd v1 timescale.")?,
            read_u64(mvhd_body, 24).ok_or("Truncated mvhd v1 duration.")?,
            108usize,
        )
    } else {
        (
            read_u32(mvhd_body, 12).ok_or("Truncated mvhd v0 timescale.")?,
            read_u32(mvhd_body, 16).ok_or("Truncated mvhd v0 duration.")? as u64,
            96usize,
        )
    };
    if timescale == 0 {
        return Err("MP4 has zero movie timescale.".into());
    }
    let mut next_track_id = read_u32(mvhd_body, next_id_rel).unwrap_or(1).max(1);
    let mut video_width = 0u32;
    let mut video_height = 0u32;

    for trak in children.iter().filter(|b| &b.kind == b"trak") {
        let t_start = trak.offset as usize + trak.header_len;
        let t_end = (trak.offset + trak.total_len) as usize;
        let Ok(t_children) = parse_child_boxes(&moov_payload[t_start..t_end]) else { continue };
        if let Some(tkhd) = t_children.iter().find(|b| &b.kind == b"tkhd") {
            let k_start = t_start + tkhd.offset as usize + tkhd.header_len;
            let k_end = t_start + (tkhd.offset + tkhd.total_len) as usize;
            let kb = &moov_payload[k_start..k_end];
            if let Some(&kv) = kb.first() {
                let id_off = if kv == 1 { 20 } else { 12 };
                if let Some(tid) = read_u32(kb, id_off) {
                    next_track_id = next_track_id.max(tid.saturating_add(1));
                }
                let wh_off = if kv == 1 { 88 } else { 76 };
                if video_width == 0 && let (Some(w), Some(h)) = (read_u32(kb, wh_off), read_u32(kb, wh_off + 4)) {
                    let wp = w >> 16;
                    let hp = h >> 16;
                    if wp > 0 && hp > 0 {
                        video_width = wp;
                        video_height = hp;
                    }
                }
            }
        }
    }

    Ok(MovieMeta {
        timescale,
        duration,
        next_track_id,
        mvhd_next_track_id_pos: mvhd_start + next_id_rel,
        video_width,
        video_height,
    })
}

/// Shifts all `stco`/`co64` chunk offsets inside `moov_payload` by `delta`.
/// If any `stco` would overflow `u32::MAX`, returns an error so callers keep sidecars instead.
fn shift_chunk_offsets(buf: &mut [u8], delta: i64) -> Result<(), String> {
    if delta == 0 {
        return Ok(());
    }
    let spans = parse_child_boxes(buf)?;
    for span in spans {
        let start = span.offset as usize + span.header_len;
        let end = (span.offset + span.total_len) as usize;
        match &span.kind {
            b"trak" | b"mdia" | b"minf" | b"stbl" => {
                shift_chunk_offsets(&mut buf[start..end], delta)?;
            }
            b"stco" => {
                let count = read_u32(&buf[start..end], 4).ok_or("Truncated stco box.")? as usize;
                let table = start + 8;
                if table + count * 4 > end {
                    return Err("stco table extends past box boundary.".into());
                }
                for i in 0..count {
                    let off = table + i * 4;
                    let old = read_u32(buf, off).unwrap() as i64;
                    let new_val = old + delta;
                    if new_val < 0 || new_val > u32::MAX as i64 {
                        return Err("MP4 exceeds 32-bit stco offset limit.".into());
                    }
                    buf[off..off + 4].copy_from_slice(&(new_val as u32).to_be_bytes());
                }
            }
            b"co64" => {
                let count = read_u32(&buf[start..end], 4).ok_or("Truncated co64 box.")? as usize;
                let table = start + 8;
                if table + count * 8 > end {
                    return Err("co64 table extends past box boundary.".into());
                }
                for i in 0..count {
                    let off = table + i * 8;
                    let old = read_u64(buf, off).unwrap() as i128;
                    let new_val = old + delta as i128;
                    if new_val < 0 || new_val > u64::MAX as i128 {
                        return Err("MP4 co64 offset overflow.".into());
                    }
                    buf[off..off + 8].copy_from_slice(&(new_val as u64).to_be_bytes());
                }
            }
            _ => {}
        }
    }
    Ok(())
}

async fn scan_top_level_boxes(path: &Path) -> Result<(Vec<BoxSpan>, u64), String> {
    let mut file = tokio::fs::File::open(path).await.map_err(|e| e.to_string())?;
    let file_len = file.metadata().await.map_err(|e| e.to_string())?.len();
    let mut boxes = Vec::new();
    let mut offset = 0u64;
    let mut hdr = [0u8; 16];
    while offset + 8 <= file_len {
        file.seek(std::io::SeekFrom::Start(offset)).await.map_err(|e| e.to_string())?;
        file.read_exact(&mut hdr[..8]).await.map_err(|e| e.to_string())?;
        let size32 = u32::from_be_bytes(hdr[0..4].try_into().unwrap());
        let kind: [u8; 4] = hdr[4..8].try_into().unwrap();
        let (header_len, total_len) = match size32 {
            0 => (8, file_len - offset),
            1 => {
                if offset + 16 > file_len {
                    return Err("Truncated 64-bit top-level MP4 box.".into());
                }
                file.read_exact(&mut hdr[8..16]).await.map_err(|e| e.to_string())?;
                let size64 = u64::from_be_bytes(hdr[8..16].try_into().unwrap());
                if size64 < 16 {
                    return Err("Invalid 64-bit top-level MP4 box size.".into());
                }
                (16, size64)
            }
            n if n < 8 => return Err("Invalid top-level MP4 box size.".into()),
            n => (8, n as u64),
        };
        if offset + total_len > file_len {
            return Err("Top-level MP4 box extends past EOF.".into());
        }
        boxes.push(BoxSpan { kind, offset, header_len, total_len });
        offset += total_len;
    }
    Ok((boxes, file_len))
}

async fn copy_range(src: &mut tokio::fs::File, dst: &mut tokio::fs::File, start: u64, len: u64) -> Result<(), String> {
    src.seek(std::io::SeekFrom::Start(start)).await.map_err(|e| e.to_string())?;
    let mut remaining = len;
    let mut buf = vec![0u8; 256 * 1024];
    while remaining > 0 {
        let want = (remaining as usize).min(buf.len());
        let n = src.read(&mut buf[..want]).await.map_err(|e| e.to_string())?;
        if n == 0 {
            return Err("Unexpected EOF while rewriting MP4.".into());
        }
        dst.write_all(&buf[..n]).await.map_err(|e| e.to_string())?;
        remaining -= n as u64;
    }
    Ok(())
}

fn format_box_header(kind: &[u8; 4], payload_len: u64) -> Vec<u8> {
    if payload_len + 8 <= u32::MAX as u64 {
        let mut h = Vec::with_capacity(8);
        h.extend_from_slice(&((payload_len + 8) as u32).to_be_bytes());
        h.extend_from_slice(kind);
        h
    } else {
        let mut h = Vec::with_capacity(16);
        h.extend_from_slice(&1u32.to_be_bytes());
        h.extend_from_slice(kind);
        h.extend_from_slice(&(payload_len + 16).to_be_bytes());
        h
    }
}

/// Injects one or more SRT/VTT subtitles as toggleable `tx3g` (`mov_text`) tracks into an existing MP4.
/// Returns the number of tracks actually embedded. Leaves `mp4_path` untouched on any error.
pub async fn inject_subtitles(mp4_path: &Path, tracks: &[SubtitleTrackInput]) -> Result<usize, String> {
    if tracks.is_empty() {
        return Ok(0);
    }
    let mut parsed_tracks = Vec::new();
    for track in tracks {
        let Ok(bytes) = tokio::fs::read(&track.path).await else { continue };
        let cues = parse_subtitles(&bytes);
        if cues.is_empty() {
            continue;
        }
        parsed_tracks.push((track.clone(), cues));
    }
    if parsed_tracks.is_empty() {
        return Ok(0);
    }

    let (boxes, _file_len) = scan_top_level_boxes(mp4_path).await?;
    if boxes.iter().any(|b| &b.kind == b"moof") {
        return Err("Fragmented MP4 is not supported for direct subtitle injection.".into());
    }
    let moov_idx = boxes.iter().position(|b| &b.kind == b"moov").ok_or("MP4 is missing moov box.")?;
    let mdat_idx = boxes.iter().position(|b| &b.kind == b"mdat").ok_or("MP4 is missing mdat box.")?;
    let moov = &boxes[moov_idx];
    let mdat = &boxes[mdat_idx];
    if moov.total_len > 64 * 1024 * 1024 {
        return Err("MP4 moov box is unexpectedly large.".into());
    }

    let mut src = tokio::fs::File::open(mp4_path).await.map_err(|e| e.to_string())?;
    let moov_payload_len = (moov.total_len - moov.header_len as u64) as usize;
    let mut moov_payload = vec![0u8; moov_payload_len];
    src.seek(std::io::SeekFrom::Start(moov.offset + moov.header_len as u64)).await.map_err(|e| e.to_string())?;
    src.read_exact(&mut moov_payload).await.map_err(|e| e.to_string())?;

    let meta = inspect_moov(&moov_payload)?;
    let total_duration_ms = (meta.duration as u128 * 1000 / meta.timescale as u128) as u64;

    // Ensure exactly one track is marked default when any track exists.
    let has_default = parsed_tracks.iter().any(|(t, _)| t.default);
    let mut next_tid = meta.next_track_id;
    let mut built_tracks = Vec::with_capacity(parsed_tracks.len());
    for (idx, (track, cues)) in parsed_tracks.iter().enumerate() {
        let is_default = if has_default { track.default } else { idx == 0 };
        let built = build_subtitle_track(
            next_tid,
            &normalize_lang(Some(&track.lang)),
            &track.label,
            is_default,
            meta.timescale,
            meta.duration,
            total_duration_ms,
            meta.video_width,
            meta.video_height,
            cues,
        );
        next_tid = next_tid.saturating_add(1);
        built_tracks.push(built);
    }

    // Patch mvhd.next_track_id
    moov_payload[meta.mvhd_next_track_id_pos..meta.mvhd_next_track_id_pos + 4]
        .copy_from_slice(&next_tid.to_be_bytes());

    let extra_moov_bytes: usize = built_tracks.iter().map(|t| t.trak.len()).sum();
    let new_moov_payload_len = moov_payload.len() + extra_moov_bytes;
    let new_moov_hdr = format_box_header(b"moov", new_moov_payload_len as u64);

    let extra_mdat_bytes: u64 = built_tracks.iter().map(|t| t.chunk_data.len() as u64).sum();
    let orig_mdat_payload_len = mdat.total_len - mdat.header_len as u64;
    let new_mdat_hdr = format_box_header(b"mdat", orig_mdat_payload_len + extra_mdat_bytes);

    let moov_before_mdat = moov_idx < mdat_idx;
    if moov_before_mdat {
        // Compute exact shift of `mdat` payload start.
        let moov_size_delta = (new_moov_hdr.len() + new_moov_payload_len) as i64 - moov.total_len as i64;
        let mdat_hdr_delta = new_mdat_hdr.len() as i64 - mdat.header_len as i64;
        let mdat_payload_shift = moov_size_delta + mdat_hdr_delta;
        shift_chunk_offsets(&mut moov_payload, mdat_payload_shift)?;
    }

    // Compute exact new file offset where appended subtitle samples will live.
    let mut sub_data_base = mdat.offset + new_mdat_hdr.len() as u64 + orig_mdat_payload_len;
    if moov_before_mdat {
        let moov_size_delta = (new_moov_hdr.len() + new_moov_payload_len) as i64 - moov.total_len as i64;
        sub_data_base = (sub_data_base as i64 + moov_size_delta) as u64;
    }

    let mut cur_sub_off = sub_data_base;
    for built in &mut built_tracks {
        if built.chunk_offset_is_64 {
            built.trak[built.chunk_offset_pos..built.chunk_offset_pos + 8]
                .copy_from_slice(&cur_sub_off.to_be_bytes());
        } else {
            built.trak[built.chunk_offset_pos..built.chunk_offset_pos + 4]
                .copy_from_slice(&(cur_sub_off as u32).to_be_bytes());
        }
        cur_sub_off += built.chunk_data.len() as u64;
    }

    let tmp_path = mp4_path.with_extension("mp4.subtmp");
    let write_res = async {
        let mut dst = tokio::fs::File::create(&tmp_path).await.map_err(|e| e.to_string())?;
        for (idx, b) in boxes.iter().enumerate() {
            if idx == moov_idx {
                dst.write_all(&new_moov_hdr).await.map_err(|e| e.to_string())?;
                dst.write_all(&moov_payload).await.map_err(|e| e.to_string())?;
                for built in &built_tracks {
                    dst.write_all(&built.trak).await.map_err(|e| e.to_string())?;
                }
            } else if idx == mdat_idx {
                dst.write_all(&new_mdat_hdr).await.map_err(|e| e.to_string())?;
                copy_range(&mut src, &mut dst, b.offset + b.header_len as u64, orig_mdat_payload_len).await?;
                for built in &built_tracks {
                    dst.write_all(&built.chunk_data).await.map_err(|e| e.to_string())?;
                }
            } else {
                copy_range(&mut src, &mut dst, b.offset, b.total_len).await?;
            }
        }
        dst.flush().await.map_err(|e| e.to_string())?;
        dst.sync_all().await.map_err(|e| e.to_string())?;
        Ok::<_, String>(())
    }
    .await;

    drop(src);
    if let Err(err) = write_res {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(err);
    }
    tokio::fs::rename(&tmp_path, mp4_path).await.map_err(|e| {
        let _ = std::fs::remove_file(&tmp_path);
        e.to_string()
    })?;
    Ok(built_tracks.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_srt_and_vtt_cues() {
        let srt = b"\xef\xbb\xbf1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i> &amp; world\r\n\r\n2\r\n00:00:02,500 --> 00:00:04,200\r\nSecond\r\n";
        let cues = parse_subtitles(srt);
        assert_eq!(cues.len(), 2);
        assert_eq!(cues[0], Cue { start_ms: 1500, end_ms: 3000, text: "Hello & world".into() });
        assert_eq!(cues[1], Cue { start_ms: 2500, end_ms: 4200, text: "Second".into() });

        let vtt = b"WEBVTT\n\nNOTE ignore\n\n00:01.200 --> 00:03.500 align:center\n<v Bob>Hi!</v>\n";
        let vtt_cues = parse_subtitles(vtt);
        assert_eq!(vtt_cues, vec![Cue { start_ms: 1200, end_ms: 3500, text: "Hi!".into() }]);
    }

    #[test]
    fn normalizes_overlapping_cues_with_gaps() {
        let cues = vec![
            Cue { start_ms: 1000, end_ms: 3000, text: "A".into() },
            Cue { start_ms: 2500, end_ms: 4000, text: "B".into() },
        ];
        let samples = build_tx3g_samples(&cues, 5000);
        // [0..1000] gap, [1000..2500] A, [2500..4000] B, [4000..5000] gap
        assert_eq!(samples.len(), 4);
        assert_eq!(samples[0].duration_ms, 1000);
        assert_eq!(samples[0].bytes, vec![0, 0]);
        assert_eq!(samples[1].duration_ms, 1500);
        assert_eq!(samples[1].bytes, vec![0, 1, b'A']);
        assert_eq!(samples[2].duration_ms, 1500);
        assert_eq!(samples[2].bytes, vec![0, 1, b'B']);
        assert_eq!(samples[3].duration_ms, 1000);
    }

    #[test]
    fn normalizes_languages() {
        assert_eq!(normalize_lang(Some("en-US")), "eng");
        assert_eq!(normalize_lang(Some("jpn")), "jpn");
        assert_eq!(normalize_lang(Some("pt_BR")), "por");
        assert_eq!(normalize_lang(Some("")), "und");
    }

    fn synthetic_faststart_mp4() -> Vec<u8> {
        let ftyp = write_box(b"ftyp", b"isom\x00\x00\x02\x00isomiso2mp41");
        let fake_video_payload = vec![0xABu8; 64];

        let mut mvhd_body = vec![0u8; 96];
        mvhd_body[8..12].copy_from_slice(&1000u32.to_be_bytes()); // timescale (after 4-byte version/flags)
        mvhd_body[12..16].copy_from_slice(&5000u32.to_be_bytes()); // duration
        mvhd_body[92..96].copy_from_slice(&2u32.to_be_bytes()); // next_track_id = 2
        let mvhd = write_full_box(b"mvhd", 0, 0, &mvhd_body);

        let mut tkhd_body = vec![0u8; 80];
        tkhd_body[8..12].copy_from_slice(&1u32.to_be_bytes()); // track_id = 1
        tkhd_body[16..20].copy_from_slice(&5000u32.to_be_bytes());
        tkhd_body[72..76].copy_from_slice(&(1280u32 << 16).to_be_bytes());
        tkhd_body[76..80].copy_from_slice(&(720u32 << 16).to_be_bytes());
        let tkhd = write_full_box(b"tkhd", 0, 3, &tkhd_body);

        // Placeholder stco pointing to ftyp + moov + mdat header.
        let build_moov = |stco_val: u32| {
            let mut stco_body = Vec::new();
            stco_body.extend_from_slice(&1u32.to_be_bytes());
            stco_body.extend_from_slice(&stco_val.to_be_bytes());
            let stco = write_full_box(b"stco", 0, 0, &stco_body);
            let stbl = write_box(b"stbl", &stco);
            let minf = write_box(b"minf", &stbl);
            let mdia = write_box(b"mdia", &minf);
            let trak = write_box(b"trak", &[tkhd.clone(), mdia].concat());
            write_box(b"moov", &[mvhd.clone(), trak].concat())
        };

        let mdat_start = (ftyp.len() + build_moov(0).len() + 8) as u32;
        let moov = build_moov(mdat_start);
        let mdat = write_box(b"mdat", &fake_video_payload);
        [ftyp, moov, mdat].concat()
    }

    #[test]
    fn injects_multiple_tracks_and_shifts_stco_in_faststart_mp4() {
        tauri::async_runtime::block_on(async {
            let dir = std::env::temp_dir().join(format!("animebai-mp4sub-{}", uuid::Uuid::new_v4().simple()));
            tokio::fs::create_dir_all(&dir).await.unwrap();
            let mp4 = dir.join("video.mp4");
            let sub_en = dir.join("en.srt");
            let sub_es = dir.join("es.vtt");
            tokio::fs::write(&mp4, synthetic_faststart_mp4()).await.unwrap();
            tokio::fs::write(&sub_en, "1\n00:00:01,000 --> 00:00:03,000\nHello\n").await.unwrap();
            tokio::fs::write(&sub_es, "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHola\n").await.unwrap();

            let count = inject_subtitles(
                &mp4,
                &[
                    SubtitleTrackInput { path: sub_en, lang: "en".into(), label: "English".into(), default: true },
                    SubtitleTrackInput { path: sub_es, lang: "es".into(), label: "Spanish".into(), default: false },
                ],
            )
            .await
            .unwrap();
            assert_eq!(count, 2);

            let (boxes, _) = scan_top_level_boxes(&mp4).await.unwrap();
            let full = tokio::fs::read(&mp4).await.unwrap();
            let moov = boxes.iter().find(|b| &b.kind == b"moov").unwrap();
            let mdat = boxes.iter().find(|b| &b.kind == b"mdat").unwrap();
            let moov_bytes = &full[moov.offset as usize + moov.header_len..(moov.offset + moov.total_len) as usize];
            let children = parse_child_boxes(moov_bytes).unwrap();
            let traks: Vec<_> = children.iter().filter(|b| &b.kind == b"trak").collect();
            assert_eq!(traks.len(), 3);

            // Original track's stco must now point to the exact start of mdat payload.
            let orig_trak = &moov_bytes[traks[0].offset as usize + traks[0].header_len..(traks[0].offset + traks[0].total_len) as usize];
            let mdat_payload_start = mdat.offset + mdat.header_len as u64;
            let mut found_shifted = false;
            for w in orig_trak.windows(8) {
                if &w[0..4] == b"stco" {
                    let val_pos = orig_trak.iter().position(|_| false);
                    let _ = val_pos;
                    found_shifted = orig_trak.windows(4).any(|b| u32::from_be_bytes(b.try_into().unwrap()) == mdat_payload_start as u32);
                }
            }
            assert!(found_shifted, "video stco was not shifted to new mdat offset");
            assert_eq!(&full[mdat_payload_start as usize..mdat_payload_start as usize + 64], &[0xABu8; 64]);

            // Default track has tkhd flags=3, second track has flags=2.
            let sub1 = &moov_bytes[traks[1].offset as usize + traks[1].header_len..(traks[1].offset + traks[1].total_len) as usize];
            let sub2 = &moov_bytes[traks[2].offset as usize + traks[2].header_len..(traks[2].offset + traks[2].total_len) as usize];
            assert_eq!(sub1[11], 3);
            assert_eq!(sub2[11], 2);
            // Both track names preserved in udta/name.
            assert!(sub1.windows(7).any(|w| w == b"English"));
            assert!(sub2.windows(7).any(|w| w == b"Spanish"));
            // Check payload of track 1 contains encoded "Hello".
            assert!(full[mdat_payload_start as usize + 64..].windows(7).any(|w| w == b"\x00\x05Hello"));
            assert!(full[mdat_payload_start as usize + 64..].windows(6).any(|w| w == b"\x00\x04Hola"));

            let _ = tokio::fs::remove_dir_all(&dir).await;
        });
    }

    #[test]
    #[ignore]
    fn real_mp4_subtitle_injection_passes_ffprobe() {
        tauri::async_runtime::block_on(async {
            let dir = std::env::temp_dir().join(format!("animebai-mp4probe-{}", uuid::Uuid::new_v4().simple()));
            tokio::fs::create_dir_all(&dir).await.unwrap();
            let sub_en = dir.join("en.srt");
            let sub_es = dir.join("es.vtt");
            tokio::fs::write(&sub_en, "1\n00:00:00,500 --> 00:00:02,000\nHello world\n").await.unwrap();
            tokio::fs::write(&sub_es, "WEBVTT\n\n00:00:00.500 --> 00:00:02.000\nHola mundo\n").await.unwrap();

            for (name, faststart) in [("faststart.mp4", true), ("tailmoov.mp4", false)] {
                let mp4 = dir.join(name);
                let mut cmd = std::process::Command::new("ffmpeg");
                cmd.args([
                    "-hide_banner", "-loglevel", "error", "-y",
                    "-f", "lavfi", "-i", "color=c=black:s=320x240:d=3:r=24",
                    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo:d=3",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-shortest",
                ]);
                if faststart {
                    cmd.args(["-movflags", "+faststart"]);
                }
                assert!(cmd.arg(&mp4).status().unwrap().success(), "ffmpeg sample generation failed");

                let count = inject_subtitles(
                    &mp4,
                    &[
                        SubtitleTrackInput { path: sub_en.clone(), lang: "en".into(), label: "English".into(), default: true },
                        SubtitleTrackInput { path: sub_es.clone(), lang: "es".into(), label: "Spanish".into(), default: false },
                    ],
                )
                .await
                .unwrap();
                assert_eq!(count, 2);

                let probe = std::process::Command::new("ffprobe")
                    .args([
                        "-v", "error", "-select_streams", "s",
                        "-show_entries", "stream=codec_name:stream_tags=language,handler_name:stream_disposition=default",
                        "-of", "json",
                    ])
                    .arg(&mp4)
                    .output()
                    .unwrap();
                assert!(probe.status.success(), "ffprobe failed: {}", String::from_utf8_lossy(&probe.stderr));
                let json: serde_json::Value = serde_json::from_slice(&probe.stdout).unwrap();
                let streams = json["streams"].as_array().unwrap();
                assert_eq!(streams.len(), 2, "ffprobe output for {name}: {json}");
                assert_eq!(streams[0]["codec_name"], "mov_text");
                assert_eq!(streams[0]["tags"]["language"], "eng");
                assert_eq!(streams[0]["disposition"]["default"], 1);
                assert_eq!(streams[1]["codec_name"], "mov_text");
                assert_eq!(streams[1]["tags"]["language"], "spa");
                assert_eq!(streams[1]["disposition"]["default"], 0);

                // Ensure video + audio decode cleanly after stco shift.
                let decode = std::process::Command::new("ffmpeg")
                    .args(["-v", "error", "-i"])
                    .arg(&mp4)
                    .args(["-f", "null", "-"])
                    .output()
                    .unwrap();
                assert!(decode.status.success(), "ffmpeg decode failed for {name}: {}", String::from_utf8_lossy(&decode.stderr));

                // Extract subtitle stream 0 to SRT and confirm text survives round-trip.
                let out_srt = dir.join(format!("{name}.out.srt"));
                let extract = std::process::Command::new("ffmpeg")
                    .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
                    .arg(&mp4)
                    .args(["-map", "0:s:0"])
                    .arg(&out_srt)
                    .output()
                    .unwrap();
                assert!(extract.status.success(), "subtitle extract failed for {name}: {}", String::from_utf8_lossy(&extract.stderr));
                let extracted = tokio::fs::read_to_string(&out_srt).await.unwrap();
                assert!(extracted.contains("Hello world"), "missing cue in {extracted}");
            }

            let _ = tokio::fs::remove_dir_all(&dir).await;
        });
    }
}
