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

/** Fetches any subtitle track (remote or blob:) and returns it as WebVTT text. */
export async function loadSubtitleVtt(
  track: SubtitleTrack,
  useRustProxy: boolean,
  headers?: Record<string, string>,
): Promise<string> {
  const text = track.url.startsWith("blob:")
    ? await (await fetch(track.url)).text()
    : await proxyFetchText(track.url, headers, useRustProxy);
  return srtToVtt(text);
}

export function vttBlobUrl(vtt: string): string {
  return URL.createObjectURL(new Blob([vtt], { type: "text/vtt;charset=utf-8" }));
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

function vttSeconds(stamp: string): number {
  const parts = stamp.trim().split(":").map(Number);
  return parts.reduce((total, part) => total * 60 + part, 0);
}

/** Parses WebVTT cues into plain text lines for the embed overlay; styling tags are dropped. */
export function parseVttCues(vtt: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  for (const block of vtt.replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const lines = block.split("\n");
    const timeIdx = lines.findIndex((line) => line.includes("-->"));
    if (timeIdx < 0) continue;
    const match = lines[timeIdx].match(/([\d:.]+)\s*-->\s*([\d:.]+)/);
    if (!match) continue;
    const start = vttSeconds(match[1]);
    const end = vttSeconds(match[2]);
    const text = lines
      .slice(timeIdx + 1)
      .join("\n")
      .replace(/<[^>]*>/g, "")
      .replace(/\{\\[^}]*\}/g, "")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
      .trim();
    if (text && Number.isFinite(start) && Number.isFinite(end) && end > start) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function cuesAt(cues: SubtitleCue[], time: number): SubtitleCue[] {
  return cues.filter((cue) => cue.start <= time && time < cue.end);
}

/** OpenSubtitles language codes offered for the preferred-language setting. */
export const SUBTITLE_LANGUAGES: Array<{ code: string; name: string }> = [
  { code: "eng", name: "English" },
  { code: "spa", name: "Spanish" },
  { code: "fre", name: "French" },
  { code: "ger", name: "German" },
  { code: "ita", name: "Italian" },
  { code: "por", name: "Portuguese" },
  { code: "pob", name: "Portuguese (Brazil)" },
  { code: "dut", name: "Dutch" },
  { code: "pol", name: "Polish" },
  { code: "rus", name: "Russian" },
  { code: "ukr", name: "Ukrainian" },
  { code: "tur", name: "Turkish" },
  { code: "gre", name: "Greek" },
  { code: "rum", name: "Romanian" },
  { code: "hun", name: "Hungarian" },
  { code: "cze", name: "Czech" },
  { code: "swe", name: "Swedish" },
  { code: "dan", name: "Danish" },
  { code: "fin", name: "Finnish" },
  { code: "nor", name: "Norwegian" },
  { code: "ara", name: "Arabic" },
  { code: "heb", name: "Hebrew" },
  { code: "per", name: "Persian" },
  { code: "hin", name: "Hindi" },
  { code: "ind", name: "Indonesian" },
  { code: "may", name: "Malay" },
  { code: "tgl", name: "Tagalog" },
  { code: "vie", name: "Vietnamese" },
  { code: "tha", name: "Thai" },
  { code: "chi", name: "Chinese" },
  { code: "jpn", name: "Japanese" },
  { code: "kor", name: "Korean" },
];

const MAX_PER_LANGUAGE = 5;
const ONLINE_SUBTITLES_BASE = "https://opensubtitles-v3.strem.io/subtitles";

export interface OnlineSubtitleQuery {
  imdbId: string;
  mediaType: "movie" | "tv";
  season?: number;
  episode?: number;
}

export function onlineSubtitlesUrl(query: OnlineSubtitleQuery): string | null {
  if (!/^tt\d+$/.test(query.imdbId)) return null;
  if (query.mediaType === "movie") return `${ONLINE_SUBTITLES_BASE}/movie/${query.imdbId}.json`;
  if (!query.season || !query.episode) return null;
  return `${ONLINE_SUBTITLES_BASE}/series/${query.imdbId}:${query.season}:${query.episode}.json`;
}

/**
 * Turns the addon's raw list into menu tracks: the preferred language first, then known
 * languages in menu order. Keeps MAX_PER_LANGUAGE alternates for the preferred language, 2 for others.
 */
export function rankOnlineSubtitles(raw: unknown, preferred: string): SubtitleTrack[] {
  const list = (raw as { subtitles?: unknown })?.subtitles;
  if (!Array.isArray(list)) return [];
  const byLang = new Map<string, string[]>();
  for (const item of list) {
    const { url, lang } = (item ?? {}) as { url?: unknown; lang?: unknown };
    if (typeof url !== "string" || !/^https:\/\//i.test(url) || typeof lang !== "string" || !lang) continue;
    const urls = byLang.get(lang) ?? [];
    if (urls.length < (lang === preferred ? MAX_PER_LANGUAGE : 2) && !urls.includes(url)) urls.push(url);
    byLang.set(lang, urls);
  }
  const order = (lang: string) => {
    if (lang === preferred) return -1;
    const idx = SUBTITLE_LANGUAGES.findIndex((l) => l.code === lang);
    return idx < 0 ? SUBTITLE_LANGUAGES.length : idx;
  };
  return [...byLang.keys()]
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b))
    .flatMap((lang) => {
      const name = SUBTITLE_LANGUAGES.find((l) => l.code === lang)?.name ?? lang.toUpperCase();
      const urls = byLang.get(lang) ?? [];
      return urls.map((url, i) => ({ label: urls.length > 1 ? `${name} ${i + 1}` : name, lang, url, online: true }));
    });
}

export async function fetchOnlineSubtitles(
  query: OnlineSubtitleQuery,
  preferred: string,
  useRustProxy: boolean,
): Promise<SubtitleTrack[]> {
  const url = onlineSubtitlesUrl(query);
  if (!url) return [];
  return rankOnlineSubtitles(JSON.parse(await proxyFetchText(url, undefined, useRustProxy)), preferred);
}

export async function fileToSubtitleTrack(file: File): Promise<SubtitleTrack> {
  const raw = await file.text();
  const vtt = srtToVtt(raw);
  const url = URL.createObjectURL(new Blob([vtt], { type: "text/vtt;charset=utf-8" }));
  const label = file.name.replace(/\.(srt|vtt)$/i, "") || "Local Subtitles";
  return { label, lang: "und", url };
}
