import type { DownloadQualityPref } from "./types.ts";

export function downloadSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
}

export function downloadPercent({ done, total }: { done: number; total: number }): number | undefined {
  return total ? Math.min(100, Math.floor((done / total) * 100)) : undefined;
}

/** Last progress reading for one download, used to smooth its speed. */
export interface SpeedSample {
  at: number;
  bytes: number;
  /** Bytes per second, undefined until two readings exist. */
  speed?: number;
}

/** Folds a new byte count into the running speed (exponential moving average). */
export function nextSpeedSample(previous: SpeedSample | undefined, bytes: number, at: number): SpeedSample {
  const seconds = previous ? (at - previous.at) / 1000 : 0;
  if (!previous || seconds <= 0 || bytes < previous.bytes) return { at, bytes, speed: previous?.speed };
  const instant = (bytes - previous.bytes) / seconds;
  return { at, bytes, speed: previous.speed === undefined ? instant : previous.speed * 0.8 + instant * 0.2 };
}

/**
 * Estimates final size and time left. `done/total` is segments for HLS and bytes for files,
 * so scaling the bytes received by that ratio works for both.
 */
export function downloadEstimate(
  { done, total, bytes }: { done: number; total: number; bytes: number },
  speed: number | undefined,
): { totalBytes?: number; secondsLeft?: number } {
  const totalBytes = done > 0 && total >= done ? Math.round((bytes * total) / done) : undefined;
  const secondsLeft = totalBytes !== undefined && speed && speed > 0 ? Math.ceil((totalBytes - bytes) / speed) : undefined;
  return { totalBytes, secondsLeft };
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** Formats a variant as resolution + estimated size when duration and bitrate are known, else its fallback label. */
export function formatVariantLabel(
  variant: { label: string; height: number; bandwidth: number },
  durationSeconds?: number,
): string {
  if (durationSeconds && durationSeconds > 0 && variant.bandwidth > 0) {
    const size = downloadSize((variant.bandwidth / 8) * durationSeconds);
    return variant.height > 0 ? `${variant.height}p · ~${size}` : `~${size}`;
  }
  return variant.label;
}

/** Picks the best variant matching the saved quality preference. */
export function pickPreferredVariant<T extends { height: number; bandwidth: number }>(
  variants: T[],
  pref: DownloadQualityPref,
): T {
  const byBest = (a: T, b: T) => b.height - a.height || b.bandwidth - a.bandwidth;
  if (pref === "ask" || pref === "best") return [...variants].sort(byBest)[0];
  const cap = Number(pref);
  const underCap = variants.filter((v) => v.height > 0 && v.height <= cap).sort(byBest);
  if (underCap.length) return underCap[0];
  const withHeight = variants.filter((v) => v.height > 0).sort((a, b) => a.height - b.height || a.bandwidth - b.bandwidth);
  return withHeight[0] ?? [...variants].sort(byBest)[0];
}

/**
 * Probes stream candidates in order, preferring the first master playlist (or multi-variant stream)
 * so child video-only media playlists captured later do not hide available qualities or audio tracks.
 */
export async function resolveProbe<
  TStream extends { kind?: "hls" | "dash" | "file" },
  TProbe extends { variants: readonly object[]; master?: boolean },
>(
  candidates: TStream[],
  probe: (stream: TStream) => Promise<TProbe>,
  limit = 20,
): Promise<{ stream: TStream; probe: TProbe }> {
  let fallback: { stream: TStream; probe: TProbe } | undefined;
  let firstError: unknown;
  for (const stream of candidates.slice(0, limit)) {
    if (fallback && stream.kind === "file") break;
    try {
      const result = await probe(stream);
      const hasAudio = result.variants.some((v) => "audio" in v && Boolean((v as { audio?: unknown }).audio));
      if (result.master || result.variants.length > 1 || hasAudio) {
        return { stream, probe: result };
      }
      fallback ??= { stream, probe: result };
    } catch (error) {
      firstError ??= error;
    }
  }
  if (fallback) return fallback;
  throw firstError ?? new Error("No downloadable stream found.");
}
