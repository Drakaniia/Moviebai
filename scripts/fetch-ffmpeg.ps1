# Downloads the pinned ffmpeg build that ships next to Moviebai.exe for HLS-to-MP4 downloads.
$ErrorActionPreference = "Stop"
$Url = "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip"
$Sha256 = "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd"
$Target = Join-Path $PSScriptRoot "..\src-tauri\binaries\ffmpeg-x86_64-pc-windows-msvc.exe"

if (Test-Path $Target) { Write-Host "ffmpeg already present: $Target"; exit 0 }

$Work = Join-Path ([IO.Path]::GetTempPath()) ("moviebai-ffmpeg-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Force $Work | Out-Null
try {
  $Zip = Join-Path $Work "ffmpeg.zip"
  Invoke-WebRequest -Uri $Url -OutFile $Zip -UseBasicParsing
  $Actual = (Get-FileHash -Algorithm SHA256 $Zip).Hash.ToLower()
  if ($Actual -ne $Sha256) { throw "ffmpeg checksum mismatch: $Actual" }
  Expand-Archive -Path $Zip -DestinationPath $Work
  $Exe = Get-ChildItem -Path $Work -Recurse -Filter ffmpeg.exe | Select-Object -First 1
  if (-not $Exe) { throw "ffmpeg.exe not found in archive" }
  New-Item -ItemType Directory -Force (Split-Path $Target) | Out-Null
  Copy-Item $Exe.FullName $Target
  Write-Host "ffmpeg ready: $Target"
} finally {
  Remove-Item -Recurse -Force $Work
}
