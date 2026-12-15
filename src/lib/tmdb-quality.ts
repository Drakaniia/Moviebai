import { tmdbGet } from "./tmdb-client.ts";
import type { QualityStatus } from "./types.ts";

export interface TmdbReleaseDatesCountry {
  iso_3166_1?: string;
  release_dates?: Array<{ type?: number; release_date?: string }>;
}

/** TV shows air directly on broadcast/streaming: aired = HD, future/unknown = hidden. */
export function tvQuality(releaseDate: string, now = new Date()): QualityStatus {
  if (!releaseDate) return null;
  const today = now.toISOString().slice(0, 10);
  return releaseDate.slice(0, 10) <= today ? "hd" : null;
}

/**
 * Determine movie quality from TMDB /movie/{id}/release_dates.
 * Types 4 (Digital), 5 (Physical), 6 (TV) on or before today => HD;
 * Types 1-3 (Premiere/Theatrical) or past releaseDate without digital => CAM;
 * Future/missing release => null (hidden).
 */
export function qualityFromReleaseDates(
  results: TmdbReleaseDatesCountry[] | undefined,
  releaseDate: string,
  now = new Date(),
): QualityStatus {
  const today = now.toISOString().slice(0, 10);
  let hasTheatrical = false;
  for (const country of results ?? []) {
    for (const rel of country.release_dates ?? []) {
      const date = rel.release_date?.slice(0, 10);
      if (!date || date > today) continue;
      if (rel.type === 4 || rel.type === 5 || rel.type === 6) return "hd";
      if (rel.type === 1 || rel.type === 2 || rel.type === 3) hasTheatrical = true;
    }
  }
  if (hasTheatrical) return "cam";
  if (releaseDate && releaseDate.slice(0, 10) <= today) return "cam";
  return null;
}

const movieQualityCache = new Map<number, QualityStatus>();
const movieQualityInflight = new Map<number, Promise<QualityStatus>>();
const MAX_QUALITY_CONCURRENCY = 6;
let activeQualityRequests = 0;
const qualityQueue: Array<() => void> = [];

function runQualitySlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeQualityRequests++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeQualityRequests--;
          qualityQueue.shift()?.();
        });
    };
    if (activeQualityRequests < MAX_QUALITY_CONCURRENCY) start();
    else qualityQueue.push(start);
  });
}

export function getCachedMovieQuality(movieId: number): QualityStatus | undefined {
  return movieQualityCache.get(movieId);
}

export function cacheMovieQuality(movieId: number, status: QualityStatus): void {
  movieQualityCache.set(movieId, status);
}

export async function fetchMovieQuality(
  apiKey: string,
  movieId: number,
  releaseDate: string,
): Promise<QualityStatus> {
  const cached = movieQualityCache.get(movieId);
  if (cached !== undefined) return cached;

  const today = new Date().toISOString().slice(0, 10);
  if (!apiKey.trim()) {
    return releaseDate && releaseDate.slice(0, 10) <= today ? "hd" : null;
  }

  let inflight = movieQualityInflight.get(movieId);
  if (!inflight) {
    inflight = runQualitySlot(async () => {
      try {
        const data = await tmdbGet<{ results?: TmdbReleaseDatesCountry[] }>(
          apiKey,
          `/movie/${movieId}/release_dates`,
        );
        const status = qualityFromReleaseDates(data.results, releaseDate);
        movieQualityCache.set(movieId, status);
        return status;
      } catch {
        // Do not cache transient network errors; fall back without claiming HD.
        return null;
      } finally {
        movieQualityInflight.delete(movieId);
      }
    });
    movieQualityInflight.set(movieId, inflight);
  }
  return inflight;
}
