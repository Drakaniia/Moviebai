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
