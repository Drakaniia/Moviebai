import type { MediaItem, MediaType } from "./types.ts";

const TMDB_BASE = "https://api.themoviedb.org/3";
const IMG_BASE = "https://image.tmdb.org/t/p";

export interface TmdbRawItem {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
  origin_country?: string[];
}

export type TmdbImageSize = "w185" | "w342" | "w500" | "w780" | "w1280" | "original";

const TMDB_CACHE_KEY = "moviebai.tmdb.cache.v1";
const TMDB_CACHE_TTL_MS = 45 * 60 * 1000;
const TMDB_CACHE_MAX_ENTRIES = 80;

interface CacheEntry {
  expiresAt: number;
  data: unknown;
}

const memCache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
let diskLoaded = false;

function hashKey(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== "undefined" && "localStorage" in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

function loadDiskCache(): void {
  if (diskLoaded) return;
  diskLoaded = true;
  const storage = getStorage();
  if (!storage) return;
  try {
    const raw = storage.getItem(TMDB_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CacheEntry>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.expiresAt === "number" && v.expiresAt > now) {
        memCache.set(k, v);
      }
    }
  } catch {
    // Corrupt cache should never block API requests.
  }
}

function persistDiskCache(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const now = Date.now();
    const out: Record<string, CacheEntry> = {};
    for (const [k, v] of memCache) {
      if (v.expiresAt > now) out[k] = v;
    }
    storage.setItem(TMDB_CACHE_KEY, JSON.stringify(out));
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearTmdbCache(): void {
  memCache.clear();
  inflight.clear();
  try {
    getStorage()?.removeItem(TMDB_CACHE_KEY);
  } catch {
    // Ignore.
  }
}

export function tmdbImage(
  path: string | null | undefined,
  size: TmdbImageSize = "w500",
): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${IMG_BASE}/${size}${path.startsWith("/") ? path : `/${path}`}`;
}

export function isBearerToken(key: string): boolean {
  const trimmed = key.trim();
  return trimmed.startsWith("eyJ") || trimmed.length > 60;
}

// Share the request budget across per-title quality and studio lookups.
const MAX_DETAIL_CONCURRENCY = 6;
let activeDetailRequests = 0;
const detailQueue: Array<() => void> = [];

export function runDetailSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeDetailRequests++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeDetailRequests--;
          detailQueue.shift()?.();
        });
    };
    if (activeDetailRequests < MAX_DETAIL_CONCURRENCY) start();
    else detailQueue.push(start);
  });
}

export async function tmdbGet<T>(
  apiKey: string,
  path: string,
  params: Record<string, string | number | undefined> = {},
): Promise<T> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new Error("TMDB API key not configured");
  }

  const url = new URL(`${TMDB_BASE}${path}`);
  const sortedEntries = Object.entries(params)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined && entry[1] !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  for (const [k, v] of sortedEntries) {
    url.searchParams.set(k, String(v));
  }

  loadDiskCache();
  const cacheKey = `${hashKey(trimmed)}:${path}?${url.searchParams.toString()}`;
  const now = Date.now();
  const cached = memCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data as T;
  }

  const pending = inflight.get(cacheKey);
  if (pending) {
    return pending as Promise<T>;
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (isBearerToken(trimmed)) {
    headers.Authorization = `Bearer ${trimmed}`;
  } else {
    url.searchParams.set("api_key", trimmed);
  }

  const req = fetch(url.toString(), { headers })
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`TMDB error ${res.status}: ${res.statusText}`);
      }
      const data = (await res.json()) as T;
      memCache.delete(cacheKey);
      memCache.set(cacheKey, { expiresAt: Date.now() + TMDB_CACHE_TTL_MS, data });
      while (memCache.size > TMDB_CACHE_MAX_ENTRIES) {
        const oldest = memCache.keys().next().value;
        if (oldest === undefined) break;
        memCache.delete(oldest);
      }
      persistDiskCache();
      return data;
    })
    .finally(() => {
      inflight.delete(cacheKey);
    });

  inflight.set(cacheKey, req);
  return req;
}

export function mapTmdbItem(raw: TmdbRawItem, fallbackType?: MediaType): MediaItem | null {
  const type =
    raw.media_type === "movie" || raw.media_type === "tv"
      ? raw.media_type
      : fallbackType;
  if (!type) return null;

  return {
    id: raw.id,
    mediaType: type,
    title: raw.title || raw.name || "Untitled",
    overview: raw.overview || "",
    posterPath: raw.poster_path ?? null,
    backdropPath: raw.backdrop_path ?? null,
    releaseDate: raw.release_date || raw.first_air_date || "",
    voteAverage: typeof raw.vote_average === "number" ? raw.vote_average : 0,
    genreIds: Array.isArray(raw.genre_ids) ? raw.genre_ids : [],
  };
}

// Lists are rendered keyed by type+id; a repeated TMDB entry would crash the page.
export function dedupeMedia(items: MediaItem[]): MediaItem[] {
  return items.filter(
    (item, i, all) => all.findIndex((x) => x.id === item.id && x.mediaType === item.mediaType) === i,
  );
}

export function mapList(results: TmdbRawItem[] | undefined, fallbackType?: MediaType): MediaItem[] {
  if (!Array.isArray(results)) return [];
  return dedupeMedia(
    results
      .map((r) => mapTmdbItem(r, fallbackType))
      .filter((item): item is MediaItem => item !== null),
  );
}
