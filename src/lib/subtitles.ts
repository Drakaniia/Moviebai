import { proxyFetchText } from "./proxy.ts";
import type { SubtitleTrack } from "./types.ts";

/**
 * Converts SubRip (.srt) text into browser-compatible WebVTT (.vtt).
 * Passes through input that already begins with WEBVTT.
 */
export function srtToVtt(raw: string): string {
  const cleaned = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!cleaned) return "WEBVTT\n\n";
  if (/^WEBVTT\b/i.test(cleaned)) return `${cleaned}\n`;

  const blocks = cleaned.split(/\n{2,}/);
  const cues: string[] = [];

  for (const block of blocks) {
    const lines = block.split("\n");
    if (lines.length === 0) continue;

    // Drop optional numeric sequence line before timestamp
    const first = lines[0].trim();
    const startIdx = /^\d+$/.test(first) && lines.length > 1 ? 1 : 0;
    const timeLine = lines[startIdx];
    if (!timeLine || !timeLine.includes("-->")) continue;

    const vttTime = timeLine.replace(
      /(\d{1,2}:\d{2}:\d{2}),(\d{3})/g,
      "$1.$2",
    );
    const body = lines.slice(startIdx + 1).join("\n").trim();
    if (!body) continue;
    cues.push(`${vttTime}\n${body}`);
  }

  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

export async function loadSubtitleBlobUrl(
  track: SubtitleTrack,
  useRustProxy: boolean,
  headers?: Record<string, string>,
): Promise<string> {
  if (track.url.startsWith("blob:")) return track.url;
  const text = await proxyFetchText(track.url, headers, useRustProxy);
  const vtt = srtToVtt(text);
  return URL.createObjectURL(new Blob([vtt], { type: "text/vtt;charset=utf-8" }));
}

export async function fileToSubtitleTrack(file: File): Promise<SubtitleTrack> {
  const raw = await file.text();
  const vtt = srtToVtt(raw);
  const url = URL.createObjectURL(new Blob([vtt], { type: "text/vtt;charset=utf-8" }));
  const label = file.name.replace(/\.(srt|vtt)$/i, "") || "Local Subtitles";
  return { label, lang: "und", url };
}
