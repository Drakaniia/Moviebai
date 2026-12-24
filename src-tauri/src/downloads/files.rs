use super::{storage_error, StreamKind};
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
    let exe = std::env::current_exe()
        .ok()
        .and_then(|exe| Some(exe.parent()?.join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" })))
        .filter(|path| path.is_file())
        .unwrap_or_else(|| "ffmpeg".into());
    let partial = output.with_extension("mp4.part");
    let mut command = tokio::process::Command::new(exe);
    command.args(["-hide_banner", "-loglevel", "error", "-y"]);
    for input in inputs {
        command.arg("-i").arg(input);
    }
    let audio = if inputs.len() > 1 { "1:a:0" } else { "0:a:0" };
    command
        .args(["-map", "0:v:0", "-map", audio, "-c", "copy", "-movflags", "+faststart", "-f", "mp4"])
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

/// Puts the finished video in the download folder. Returns the path and whether it is final.
pub(super) async fn place_video(kind: StreamKind, inputs: &[PathBuf], ext: &str, folder: &Path, base: &str) -> Result<(PathBuf, bool), String> {
    #[cfg(not(target_os = "android"))]
    if kind != StreamKind::File {
        let target = unique_path(folder, base, "mp4");
        remux(inputs, &target).await?;
        return Ok((target, true));
    }
    let _ = kind;
    let target = unique_path(folder, base, ext);
    move_file(&inputs[0], &target).await?;
    if inputs.len() > 1 {
        let audio = target.with_extension(format!("audio.{ext}"));
        move_file(&inputs[1], &audio).await?;
        // Android has no ffmpeg; the WebView merges video + audio into .mp4 via MediaMuxer afterwards.
        return Ok((target, false));
    }
    // Android has no ffmpeg; the WebView converts .ts to .mp4 via MediaMuxer afterwards.
    Ok((target, ext != "ts"))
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
