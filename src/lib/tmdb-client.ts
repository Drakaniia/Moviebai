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
}

export function tmdbImage(
  path: string | null | undefined,
  size: "w342" | "w500" | "w780" | "w1280" | "original" = "w500",
): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${IMG_BASE}/${size}${path.startsWith("/") ? path : `/${path}`}`;
}

export function isBearerToken(key: string): boolean {
  const trimmed = key.trim();
  return trimmed.startsWith("eyJ") || trimmed.length > 60;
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
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (isBearerToken(trimmed)) {
    headers.Authorization = `Bearer ${trimmed}`;
  } else {
    url.searchParams.set("api_key", trimmed);
  }

  const res = await fetch(url.toString(), { headers });
  if (!res.ok) {
    throw new Error(`TMDB error ${res.status}: ${res.statusText}`);
  }
  return (await res.json()) as T;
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
