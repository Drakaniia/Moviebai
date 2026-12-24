use super::mp4_subs::{self, SubtitleTrackInput};
use super::{SavedSubtitle, StreamKind, storage_error};
use std::path::{Path, PathBuf};
use tokio::fs;

pub(super) async fn write_atomic(path: &Path, data: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, data).await.map_err(storage_error)?;
    fs::rename(&tmp, path).await.map_err(storage_error)
}

pub(super) fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c })
        .collect();
    let cleaned = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let cleaned: String = cleaned.trim_matches(['.', ' ']).chars().take(120).collect();
    if cleaned.is_empty() { "Moviebai video".into() } else { cleaned }
}

pub(super) fn unique_path(folder: &Path, base: &str, ext: &str) -> PathBuf {
    let mut path = folder.join(format!("{base}.{ext}"));
    let mut n = 2;
    while path.exists() {
        path = folder.join(format!("{base} ({n}).{ext}"));
        n += 1;
    }
    path
}

pub(super) async fn move_file(from: &Path, to: &Path) -> Result<(), String> {
    if fs::rename(from, to).await.is_err() {
        // Rename fails across drives; copy instead.
        fs::copy(from, to).await.map_err(storage_error)?;
        let _ = fs::remove_file(from).await;
    }
    Ok(())
}

#[cfg(not(target_os = "android"))]
pub(super) async fn remux(inputs: &[PathBuf], output: &Path) -> Result<(), String> {
    remux_with_subtitles(inputs, &[], output).await?;
    Ok(())
}

#[cfg(not(target_os = "android"))]
async fn run_ffmpeg_remux(
    exe: &Path,
    inputs: &[PathBuf],
    subs: &[SubtitleTrackInput],
    output: &Path,
) -> Result<(), String> {
    let partial = output.with_extension("mp4.part");
    let mut command = tokio::process::Command::new(exe);
    command.args(["-hide_banner", "-loglevel", "error", "-y"]);
    for input in inputs {
        command.arg("-i").arg(input);
    }
    for sub in subs {
        command.arg("-i").arg(&sub.path);
    }
    let audio = if inputs.len() > 1 { "1:a:0" } else { "0:a?" };
    command.args(["-map", "0:v:0", "-map", audio]);
    let sub_base = inputs.len();
    for (idx, sub) in subs.iter().enumerate() {
        command.args(["-map", &format!("{}:0", sub_base + idx)]);
        let lang = mp4_subs::normalize_lang(Some(&sub.lang));
        command.args([format!("-metadata:s:s:{idx}"), format!("language={lang}")]);
        if !sub.label.trim().is_empty() {
            command.args([format!("-metadata:s:s:{idx}"), format!("title={}", sub.label.trim())]);
        }
        command.args([
            format!("-disposition:s:{idx}"),
            if sub.default { "default".to_string() } else { "0".to_string() },
        ]);
    }
    command.args(["-c:v", "copy", "-c:a", "copy"]);
    if !subs.is_empty() {
        command.args(["-c:s", "mov_text"]);
    }
    command
        .args(["-movflags", "+faststart", "-f", "mp4"])
        .arg(&partial)
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let result = command.output().await.map_err(|error| format!("Could not start ffmpeg: {error}"))?;
    if !result.status.success() {
        let _ = fs::remove_file(&partial).await;
        let stderr = String::from_utf8_lossy(&result.stderr);
        if stderr.contains("matches no streams") && stderr.contains(":a") {
            return Err("The selected stream has no audio track. Try another quality or server.".into());
        }
        return Err(format!("Could not convert the video to MP4: {}", stderr.lines().last().unwrap_or("ffmpeg failed")));
    }
    fs::rename(&partial, output).await.map_err(storage_error)
}

/// Remuxes video (+ optional separate audio) and optional subtitle tracks into MP4.
/// Returns `Ok(true)` when subtitles were embedded, `Ok(false)` when video succeeded without embedded subs.
#[cfg(not(target_os = "android"))]
pub(super) async fn remux_with_subtitles(
    inputs: &[PathBuf],
    subtitles: &[SubtitleTrackInput],
    output: &Path,
) -> Result<bool, String> {
    let exe = std::env::current_exe()
        .ok()
        .and_then(|exe| Some(exe.parent()?.join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" })))
        .filter(|path| path.is_file())
        .unwrap_or_else(|| "ffmpeg".into());

    if subtitles.is_empty() {
        run_ffmpeg_remux(&exe, inputs, &[], output).await?;
        return Ok(false);
    }
    if run_ffmpeg_remux(&exe, inputs, subtitles, output).await.is_ok() {
        return Ok(true);
    }
    // A malformed subtitle must never fail the video download; fall back to pure video+audio remux.
    run_ffmpeg_remux(&exe, inputs, &[], output).await?;
    Ok(false)
}

/// Puts the finished video in the download folder.
/// Returns `(path, is_final, subtitles_embedded)`.
pub(super) async fn place_video(
    kind: StreamKind,
    inputs: &[PathBuf],
    ext: &str,
    subtitles: &[SubtitleTrackInput],
    folder: &Path,
    base: &str,
) -> Result<(PathBuf, bool, bool), String> {
    #[cfg(not(target_os = "android"))]
    if kind != StreamKind::File {
        let target = unique_path(folder, base, "mp4");
        let mut embedded = remux_with_subtitles(inputs, subtitles, &target).await?;
        if !embedded && !subtitles.is_empty() {
            embedded = mp4_subs::inject_subtitles(&target, subtitles).await.is_ok_and(|n| n > 0);
        }
        return Ok((target, true, embedded));
    }
    #[cfg(not(target_os = "android"))]
    if kind == StreamKind::File && !subtitles.is_empty() && matches!(ext, "mp4" | "m4v" | "mov" | "mkv") {
        let target = unique_path(folder, base, "mp4");
        if remux_with_subtitles(inputs, subtitles, &target).await.is_ok_and(|embedded| embedded) {
            return Ok((target, true, true));
        }
        let _ = fs::remove_file(&target).await;
    }
    let _ = kind;
    let target = unique_path(folder, base, ext);
    move_file(&inputs[0], &target).await?;
    if inputs.len() > 1 {
        let audio = target.with_extension(format!("audio.{ext}"));
        move_file(&inputs[1], &audio).await?;
        // Android has no ffmpeg; Kotlin remuxes video + audio to .mp4, then finish_conversion injects subtitles.
        return Ok((target, false, false));
    }
    if ext == "ts" {
        // Android has no ffmpeg; Kotlin converts .ts to .mp4, then finish_conversion injects subtitles.
        return Ok((target, false, false));
    }
    let embedded = if ext == "mp4" && !subtitles.is_empty() {
        mp4_subs::inject_subtitles(&target, subtitles).await.is_ok_and(|n| n > 0)
    } else {
        false
    };
    Ok((target, true, embedded))
}

/// Stores subtitles either hidden inside app data (when embedded in the MP4) or as visible sidecars next to the video.
pub(super) async fn store_subtitles(
    app_sub_dir: &Path,
    video_file: &Path,
    subtitles: &[SubtitleTrackInput],
    embedded: bool,
) -> (Vec<PathBuf>, Vec<SavedSubtitle>) {
    if subtitles.is_empty() {
        return (Vec::new(), Vec::new());
    }
    if embedded {
        let _ = fs::create_dir_all(app_sub_dir).await;
    }
    let stem = video_file.with_extension("");
    let mut paths = Vec::new();
    let mut saved = Vec::new();
    for (index, sub) in subtitles.iter().enumerate() {
        let ext = sub.path.extension().and_then(|e| e.to_str()).unwrap_or("srt");
        let target = if embedded {
            app_sub_dir.join(format!("sub{index}.{ext}"))
        } else {
            let suffix = if subtitles.len() == 1 { String::new() } else { format!(".{}", index + 1) };
            PathBuf::from(format!("{}{suffix}.{ext}", stem.display()))
        };
        if move_file(&sub.path, &target).await.is_ok() {
            saved.push(SavedSubtitle {
                path: target.clone(),
                lang: sub.lang.clone(),
                label: sub.label.clone(),
                default: sub.default,
            });
            paths.push(target);
        }
    }
    (paths, saved)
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

    #[test]
    fn picks_unused_file_names() {
        let dir = std::env::temp_dir().join(format!("moviebai-test-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("Film.mp4"), b"").unwrap();
        assert_eq!(unique_path(&dir, "Film", "mp4"), dir.join("Film (2).mp4"));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
