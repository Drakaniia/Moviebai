import type {
  CastMember,
  Episode,
  Genre,
  MediaDetail,
  MediaItem,
  MediaType,
  QualityStatus,
  SeasonSummary,
} from "./types.ts";

const TMDB_BASE = "https://api.themoviedb.org/3";
const IMG_BASE = "https://image.tmdb.org/t/p";

export const COMMON_GENRES: Genre[] = [
  { id: 28, name: "Action" },
  { id: 12, name: "Adventure" },
  { id: 16, name: "Animation" },
  { id: 35, name: "Comedy" },
  { id: 80, name: "Crime" },
  { id: 18, name: "Drama" },
  { id: 14, name: "Fantasy" },
  { id: 27, name: "Horror" },
  { id: 9648, name: "Mystery" },
  { id: 10749, name: "Romance" },
  { id: 878, name: "Sci-Fi" },
  { id: 53, name: "Thriller" },
];

const EXTRA_GENRE_NAMES: Record<number, string> = {
  10751: "Family",
  10752: "War",
  10759: "Action & Adventure",
  10762: "Kids",
  10764: "Reality",
  10765: "Sci-Fi & Fantasy",
  10768: "War & Politics",
  99: "Documentary",
  36: "History",
  10402: "Music",
  37: "Western",
};

const GENRE_LOOKUP = new Map<number, string>([
  ...COMMON_GENRES.map((g) => [g.id, g.name] as const),
  ...Object.entries(EXTRA_GENRE_NAMES).map(([id, name]) => [Number(id), name] as const),
]);

export function genreNames(ids: number[], limit = 3): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const name = GENRE_LOOKUP.get(id);
    if (name && !out.includes(name)) out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

export const DEMO_DETAILS: MediaDetail[] = [
  {
    id: 10001,
    mediaType: "movie",
    title: "Tears of Steel",
    tagline: "Science fiction open movie by Blender Foundation.",
    overview:
      "In an apocalyptic Amsterdam, a group of warriors and scientists gather at the Oude Kerk to stage a desperate attempt to save the world from destructive robots using a risky technological experiment.",
    posterPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/TearsOfSteel.jpg",
    backdropPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/TearsOfSteel.jpg",
    releaseDate: "2012-09-26",
    voteAverage: 7.4,
    genreIds: [878, 28],
    runtime: 12,
    status: "Released",
    genres: [
      { id: 878, name: "Sci-Fi" },
      { id: 28, name: "Action" },
    ],
    imdbId: "tt2285752",
    cast: [
      { id: 1, name: "Derek de Lint", character: "Old Thom", profilePath: null },
      { id: 2, name: "Sergio Hasselbaink", character: "Barley", profilePath: null },
      { id: 3, name: "Rogier Schippers", character: "Captain", profilePath: null },
    ],
    trailerKey: null,
    seasons: [],
    recommendations: [],
    isDemo: true,
    demoStreams: [
      {
        id: "demo-tos-hls",
        label: "Open Movie HLS (Adaptive)",
        provider: "Demo CC",
        url: "https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8",
        kind: "hls",
        quality: "1080P",
      },
      {
        id: "demo-tos-mp4",
        label: "Open Movie MP4 (Direct)",
        provider: "Demo CC",
        url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4",
        kind: "mp4",
        quality: "720P",
      },
    ],
  },
  {
    id: 10002,
    mediaType: "movie",
    title: "Big Buck Bunny",
    tagline: "A giant, gentle rabbit faces three mischievous rodents.",
    overview:
      "A peaceful morning for a giant rabbit is disrupted by three bullying rodents. After they cross the line, Bunny prepares an elaborate woodland payback.",
    posterPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/BigBuckBunny.jpg",
    backdropPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/BigBuckBunny.jpg",
    releaseDate: "2008-04-10",
    voteAverage: 7.2,
    genreIds: [16, 35],
    runtime: 10,
    status: "Released",
    genres: [
      { id: 16, name: "Animation" },
      { id: 35, name: "Comedy" },
    ],
    imdbId: "tt1254207",
    cast: [],
    trailerKey: null,
    seasons: [],
    recommendations: [],
    isDemo: true,
    demoStreams: [
      {
        id: "demo-bbb-hls",
        label: "Mux Adaptive HLS",
        provider: "Demo CC",
        url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
        kind: "hls",
        quality: "1080P",
      },
      {
        id: "demo-bbb-mp4",
        label: "Direct MP4",
        provider: "Demo CC",
        url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
        kind: "mp4",
        quality: "720P",
      },
    ],
  },
  {
    id: 10003,
    mediaType: "movie",
    title: "Sintel",
    tagline: "A lonely young woman searches for a lost dragon.",
    overview:
      "Sintel travels across harsh lands searching for Scales, a baby dragon she once rescued and befriended, uncovering a devastating truth at the end of her quest.",
    posterPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/Sintel.jpg",
    backdropPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/Sintel.jpg",
    releaseDate: "2010-09-27",
    voteAverage: 7.8,
    genreIds: [16, 14, 12],
    runtime: 15,
    status: "Released",
    genres: [
      { id: 16, name: "Animation" },
      { id: 14, name: "Fantasy" },
      { id: 12, name: "Adventure" },
    ],
    imdbId: "tt1727587",
    cast: [
      { id: 4, name: "Halina Reijn", character: "Sintel (voice)", profilePath: null },
      { id: 5, name: "Thom Hoffman", character: "Shaman (voice)", profilePath: null },
    ],
    trailerKey: null,
    seasons: [],
    recommendations: [],
    isDemo: true,
    demoStreams: [
      {
        id: "demo-sintel-mp4",
        label: "Direct MP4",
        provider: "Demo CC",
        url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4",
        kind: "mp4",
        quality: "1080P",
      },
    ],
  },
  {
    id: 10004,
    mediaType: "movie",
    title: "Elephants Dream",
    tagline: "Two travelers explore the surreal machine world.",
    overview:
      "Inside an endless mechanical labyrinth, Proog tries to convince his skeptical companion Emo of the living nature of the machine around them.",
    posterPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/ElephantsDream.jpg",
    backdropPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/ElephantsDream.jpg",
    releaseDate: "2006-03-24",
    voteAverage: 6.7,
    genreIds: [16, 878, 9648],
    runtime: 11,
    status: "Released",
    genres: [
      { id: 16, name: "Animation" },
      { id: 878, name: "Sci-Fi" },
    ],
    imdbId: "tt0807840",
    cast: [],
    trailerKey: null,
    seasons: [],
    recommendations: [],
    isDemo: true,
    demoStreams: [
      {
        id: "demo-ed-mp4",
        label: "Direct MP4",
        provider: "Demo CC",
        url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4",
        kind: "mp4",
        quality: "720P",
      },
    ],
  },
];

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

async function tmdbGet<T>(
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

interface TmdbRawItem {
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

function mapList(results: TmdbRawItem[] | undefined, fallbackType?: MediaType): MediaItem[] {
  if (!Array.isArray(results)) return [];
  return dedupeMedia(
    results
      .map((r) => mapTmdbItem(r, fallbackType))
      .filter((item): item is MediaItem => item !== null),
  );
}

// Lists are rendered keyed by type+id; a repeated TMDB entry would crash the page.
export function dedupeMedia(items: MediaItem[]): MediaItem[] {
  return items.filter(
    (item, i, all) => all.findIndex((x) => x.id === item.id && x.mediaType === item.mediaType) === i,
  );
}

export interface HomeCatalog {
  isDemo: boolean;
  hero: MediaItem[];
  heroMovies: MediaItem[];
  heroTv: MediaItem[];
  rows: Array<{ title: string; items: MediaItem[]; ranked?: boolean }>;
}

export async function fetchHomeCatalog(apiKey: string): Promise<HomeCatalog> {
  if (!apiKey.trim()) {
    return {
      isDemo: true,
      hero: DEMO_DETAILS,
      heroMovies: DEMO_DETAILS,
      heroTv: [],
      rows: [
        { title: "Featured Movies", items: DEMO_DETAILS },
        { title: "Trending Sci-Fi & Fantasy", items: [DEMO_DETAILS[0], DEMO_DETAILS[2], DEMO_DETAILS[3]] },
        { title: "Best Open Cinema", items: DEMO_DETAILS, ranked: true },
      ],
    };
  }

  const [trendingMovies, trendingTv, popularMovies, topTv, topMovies] = await Promise.all([
    tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/trending/movie/week"),
    tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/trending/tv/week"),
    tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/movie/popular"),
    tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/tv/top_rated"),
    tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/movie/top_rated"),
  ]);

  const moviesTrending = mapList(trendingMovies.results, "movie");
  const tvTrending = mapList(trendingTv.results, "tv");
  const moviesPopular = mapList(popularMovies.results, "movie");
  const tvTop = mapList(topTv.results, "tv");
  const moviesTop = mapList(topMovies.results, "movie");

  const heroMovies = moviesTrending.filter((i) => i.backdropPath || i.posterPath).slice(0, 10);
  const heroTv = tvTrending.filter((i) => i.backdropPath || i.posterPath).slice(0, 10);

  return {
    isDemo: false,
    hero: heroMovies.length > 0 ? heroMovies : heroTv,
    heroMovies,
    heroTv,
    rows: [
      { title: "Featured Movies", items: moviesPopular },
      { title: "Featured TV Shows", items: tvTrending },
      { title: "Trending Movies", items: moviesTrending },
      { title: "Top Rated Movies", items: moviesTop.slice(0, 10), ranked: true },
      { title: "Top Rated TV Shows", items: tvTop.slice(0, 10), ranked: true },
    ],
  };
}

export interface ChannelItem {
  id: string;
  name: string;
  providerId?: number;
  companyId?: number;
  logoPath: string | null;
  monogram: string;
}

export const EXPLORE_CHANNELS: ChannelItem[] = [
  { id: "netflix", name: "Netflix", providerId: 8, logoPath: null, monogram: "N" },
  { id: "disney-plus", name: "Disney+", providerId: 337, logoPath: null, monogram: "D+" },
  { id: "hbo-max", name: "HBO Max", providerId: 1899, logoPath: null, monogram: "HBO" },
  { id: "prime-video", name: "Prime Video", providerId: 9, logoPath: null, monogram: "Prime" },
  { id: "apple-tv", name: "Apple TV+", providerId: 350, logoPath: null, monogram: "tv+" },
  { id: "hulu", name: "Hulu", providerId: 15, logoPath: null, monogram: "hulu" },
  { id: "paramount-plus", name: "Paramount+", providerId: 531, logoPath: null, monogram: "P+" },
  { id: "peacock", name: "Peacock", providerId: 386, logoPath: null, monogram: "Peacock" },
  { id: "crunchyroll", name: "Crunchyroll", providerId: 283, logoPath: null, monogram: "CR" },
  { id: "tubi", name: "Tubi", providerId: 73, logoPath: null, monogram: "tubi" },
  { id: "pluto-tv", name: "Pluto TV", providerId: 300, logoPath: null, monogram: "Pluto" },
  { id: "starz", name: "Starz", providerId: 43, logoPath: null, monogram: "STARZ" },
  { id: "amc-plus", name: "AMC+", providerId: 526, logoPath: null, monogram: "AMC+" },
  { id: "mgm-plus", name: "MGM+", providerId: 34, logoPath: null, monogram: "MGM+" },
  { id: "marvel", name: "Marvel", companyId: 420, logoPath: "/hUzeosd33nzE5MCNsZxCGEKTXaQ.png", monogram: "MARVEL" },
];

const providerLogoCache = new Map<string, Map<number, string>>();

export async function fetchExploreChannels(apiKey: string): Promise<ChannelItem[]> {
  const trimmed = apiKey.trim();
  if (!trimmed) return EXPLORE_CHANNELS;

  let logoMap = providerLogoCache.get(trimmed);
  if (!logoMap) {
    try {
      const data = await tmdbGet<{
        results: Array<{ provider_id: number; logo_path?: string | null }>;
      }>(trimmed, "/watch/providers/movie", { watch_region: "US" });
      logoMap = new Map<number, string>();
      for (const p of data.results ?? []) {
        if (p.provider_id && p.logo_path) {
          logoMap.set(p.provider_id, p.logo_path);
        }
      }
      providerLogoCache.set(trimmed, logoMap);
    } catch {
      return EXPLORE_CHANNELS;
    }
  }

  return EXPLORE_CHANNELS.map((ch) => ({
    ...ch,
    logoPath: (ch.providerId ? logoMap.get(ch.providerId) : undefined) ?? ch.logoPath,
  }));
}

export interface SearchFilterOptions {
  query: string;
  mediaType: "all" | MediaType;
  genreId?: number;
  year?: string;
  month?: number;
  providerId?: number;
  companyId?: number;
  sort?: SortKey;
  period?: PeriodKey;
  hdOnly?: boolean;
}

export type SortKey = "popular" | "views" | "rating";
export type PeriodKey = "all" | "week" | "month" | "year";

export interface TmdbReleaseDatesCountry {
  iso_3166_1?: string;
  release_dates?: Array<{ type?: number; release_date?: string }>;
}

/** ISO date (YYYY-MM-DD) for the start of a period window, or undefined for all time. */
export function periodStart(period: PeriodKey | undefined, now = new Date()): string | undefined {
  const days = { week: 7, month: 30, year: 365 }[period as Exclude<PeriodKey, "all">];
  if (!days) return undefined;
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
}

/** Inclusive ISO date range for a 1-based month (defaults to current year when year is omitted). */
export function monthDateRange(
  month: number | undefined,
  year?: string,
  now = new Date(),
): { start: string; end: string } | undefined {
  if (!month || !Number.isInteger(month) || month < 1 || month > 12) return undefined;
  const y = year && /^\d{4}$/.test(year.trim()) ? Number(year.trim()) : now.getUTCFullYear();
  const mm = String(month).padStart(2, "0");
  const lastDay = new Date(Date.UTC(y, month, 0)).getUTCDate();
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(lastDay).padStart(2, "0")}` };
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

export function buildDiscoverParams(
  targetType: MediaType,
  opts: SearchFilterOptions,
  now = new Date(),
): Record<string, string | number | undefined> {
  const today = now.toISOString().slice(0, 10);
  const sortBy =
    opts.sort === "rating"
      ? "vote_average.desc"
      : opts.sort === "views"
        ? "vote_count.desc"
        : "popularity.desc";
  const monthRange = monthDateRange(opts.month, opts.year, now);
  const since = monthRange || opts.year ? undefined : periodStart(opts.period, now);
  const params: Record<string, string | number | undefined> = {
    sort_by: sortBy,
    // Without a vote floor, rating sort is topped by titles with a single 10/10 vote.
    "vote_count.gte": opts.sort !== "rating" ? undefined : since || monthRange ? 20 : 200,
    with_genres: opts.genreId,
    with_watch_providers: opts.providerId,
    watch_region: opts.providerId ? "US" : undefined,
    with_companies: opts.companyId,
  };
  const dateField = targetType === "movie" ? "primary_release_date" : "first_air_date";
  if (monthRange) {
    params[`${dateField}.gte`] = monthRange.start;
    params[`${dateField}.lte`] =
      opts.hdOnly && targetType === "tv" && monthRange.end > today ? today : monthRange.end;
  } else if (opts.year) {
    params[targetType === "movie" ? "primary_release_year" : "first_air_date_year"] = opts.year;
    if (opts.hdOnly && targetType === "tv") {
      params["first_air_date.lte"] = today;
    }
  } else if (since) {
    params[`${dateField}.gte`] = since;
    params[`${dateField}.lte`] = today;
  } else if (opts.hdOnly && targetType === "tv") {
    params["first_air_date.lte"] = today;
  }

  if (opts.hdOnly && targetType === "movie") {
    params.with_release_type = "4|5|6";
    params["release_date.lte"] = today;
  }
  return params;
}

export async function searchOrDiscover(
  apiKey: string,
  opts: SearchFilterOptions,
  page = 1,
): Promise<{ items: MediaItem[]; isDemo: boolean; hasMore: boolean }> {
  const q = opts.query.trim();
  const monthRange = monthDateRange(opts.month, opts.year);
  const matchesDate = (releaseDate: string, since?: string): boolean => {
    if (monthRange) {
      return !!releaseDate && releaseDate >= monthRange.start && releaseDate <= monthRange.end;
    }
    if (opts.year) return releaseDate.startsWith(opts.year);
    if (since && releaseDate && releaseDate < since) return false;
    return true;
  };

  if (!apiKey.trim()) {
    const since = monthRange || opts.year ? undefined : periodStart(opts.period);
    const filtered = DEMO_DETAILS.filter((item) => {
      if (opts.mediaType !== "all" && item.mediaType !== opts.mediaType) return false;
      if (opts.genreId && !item.genreIds.includes(opts.genreId)) return false;
      if (!matchesDate(item.releaseDate, since)) return false;
      if (q && !`${item.title} ${item.overview}`.toLowerCase().includes(q.toLowerCase())) {
        return false;
      }
      return true;
    }).map((item) => ({ ...item, quality: "hd" as const }));
    if (opts.sort === "rating") filtered.sort((a, b) => b.voteAverage - a.voteAverage);
    return { items: filtered, isDemo: true, hasMore: false };
  }

  if (q) {
    const endpoint =
      opts.mediaType === "all" ? "/search/multi" : `/search/${opts.mediaType}`;
    const data = await tmdbGet<{ results: TmdbRawItem[]; total_pages?: number }>(apiKey, endpoint, {
      query: q,
      include_adult: "false",
      page,
    });
    // TMDB rejects page > 500 regardless of total_pages.
    const hasMore = page < Math.min(data.total_pages ?? 0, 500);
    let items = mapList(
      data.results,
      opts.mediaType === "all" ? undefined : opts.mediaType,
    );
    if (opts.genreId) {
      items = items.filter((i) => i.genreIds.includes(opts.genreId!));
    }
    if (monthRange || opts.year) {
      items = items.filter((i) => matchesDate(i.releaseDate));
    }
    if (opts.hdOnly) {
      const checked = await Promise.all(
        items.map(async (item): Promise<MediaItem | null> => {
          const quality =
            item.mediaType === "tv"
              ? tvQuality(item.releaseDate)
              : await fetchMovieQuality(apiKey, item.id, item.releaseDate);
          return quality === "hd" ? { ...item, quality } : null;
        }),
      );
      items = checked.filter((i): i is MediaItem => i !== null);
    }
    return { items, isDemo: false, hasMore };
  }

  const discoverFor = async (
    targetType: MediaType,
  ): Promise<{ items: MediaItem[]; hasMore: boolean }> => {
    const data = await tmdbGet<{ results: TmdbRawItem[]; total_pages?: number }>(
      apiKey,
      `/discover/${targetType}`,
      { ...buildDiscoverParams(targetType, opts), page },
    );
    const items = mapList(data.results, targetType);
    if (opts.hdOnly) {
      for (const item of items) {
        item.quality = "hd";
        if (targetType === "movie") movieQualityCache.set(item.id, "hd");
      }
    }
    return { items, hasMore: page < Math.min(data.total_pages ?? 0, 500) };
  };

  if (opts.mediaType === "all") {
    const [movieRes, tvRes] = await Promise.all([discoverFor("movie"), discoverFor("tv")]);
    const movies = movieRes.items;
    const tv = tvRes.items;
    const combined: MediaItem[] = [];
    const maxLen = Math.max(movies.length, tv.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < movies.length) combined.push(movies[i]);
      if (i < tv.length) combined.push(tv[i]);
    }
    return { items: combined, isDemo: false, hasMore: movieRes.hasMore || tvRes.hasMore };
  }

  return { ...(await discoverFor(opts.mediaType)), isDemo: false };
}

type TmdbVideo = { key: string; site: string; type: string; official?: boolean };

export function pickTrailerKey(videos: TmdbVideo[] | undefined): string | null {
  const list = videos ?? [];
  const trailer =
    list.find((v) => v.site === "YouTube" && v.type === "Trailer" && v.official) ??
    list.find((v) => v.site === "YouTube" && v.type === "Trailer") ??
    list.find((v) => v.site === "YouTube");
  return trailer?.key ?? null;
}

export async function fetchTrailerKey(
  apiKey: string,
  mediaType: MediaType,
  id: number,
): Promise<string | null> {
  if (!apiKey.trim()) {
    return DEMO_DETAILS.find((d) => d.id === id && d.mediaType === mediaType)?.trailerKey ?? null;
  }
  const data = await tmdbGet<{ results?: TmdbVideo[] }>(apiKey, `/${mediaType}/${id}/videos`);
  return pickTrailerKey(data.results);
}

interface TmdbDetailPayload extends TmdbRawItem {
  tagline?: string;
  runtime?: number | null;
  episode_run_time?: number[];
  status?: string;
  genres?: Genre[];
  imdb_id?: string | null;
  external_ids?: { imdb_id?: string | null };
  credits?: {
    cast?: Array<{
      id: number;
      name: string;
      character?: string;
      profile_path?: string | null;
    }>;
  };
  videos?: {
    results?: TmdbVideo[];
  };
  seasons?: Array<{
    season_number: number;
    name: string;
    episode_count: number;
    air_date: string | null;
    poster_path: string | null;
  }>;
  recommendations?: { results?: TmdbRawItem[] };
}

type TmdbCastMember = NonNullable<NonNullable<TmdbDetailPayload["credits"]>["cast"]>[number];

/** Top-billed cast, one entry per person: TMDB lists an actor once per role, and the UI keys cast by id. */
export function mapCast(raw: TmdbCastMember[]): CastMember[] {
  const byId = new Map<number, CastMember>();
  for (const c of raw) {
    const known = byId.get(c.id);
    if (known) {
      if (c.character) known.character = known.character ? `${known.character} / ${c.character}` : c.character;
    } else if (byId.size < 14) {
      byId.set(c.id, { id: c.id, name: c.name, character: c.character || "", profilePath: c.profile_path ?? null });
    }
  }
  return [...byId.values()];
}

export async function fetchMediaDetail(
  apiKey: string,
  mediaType: MediaType,
  id: number,
): Promise<MediaDetail> {
  const demo = DEMO_DETAILS.find((d) => d.id === id && d.mediaType === mediaType);
  if (demo && !apiKey.trim()) {
    return {
      ...demo,
      recommendations: DEMO_DETAILS.filter((d) => d.id !== demo.id),
    };
  }

  const raw = await tmdbGet<TmdbDetailPayload>(apiKey, `/${mediaType}/${id}`, {
    append_to_response: "credits,videos,external_ids,recommendations",
  });

  const trailerKey = pickTrailerKey(raw.videos?.results);

  const cast = mapCast(raw.credits?.cast ?? []);

  const seasons: SeasonSummary[] = (raw.seasons ?? [])
    .filter((s) => s.season_number > 0)
    .map((s) => ({
      seasonNumber: s.season_number,
      name: s.name,
      episodeCount: s.episode_count,
      airDate: s.air_date,
      posterPath: s.poster_path,
    }));

  const runtime =
    typeof raw.runtime === "number"
      ? raw.runtime
      : raw.episode_run_time?.[0] ?? null;

  return {
    id: raw.id,
    mediaType,
    title: raw.title || raw.name || "Untitled",
    tagline: raw.tagline || "",
    overview: raw.overview || "",
    posterPath: raw.poster_path ?? null,
    backdropPath: raw.backdrop_path ?? null,
    releaseDate: raw.release_date || raw.first_air_date || "",
    voteAverage: typeof raw.vote_average === "number" ? raw.vote_average : 0,
    genreIds: (raw.genres ?? []).map((g) => g.id),
    runtime,
    status: raw.status || "",
    genres: raw.genres ?? [],
    imdbId: raw.imdb_id || raw.external_ids?.imdb_id || null,
    cast,
    trailerKey,
    seasons,
    recommendations: mapList(raw.recommendations?.results, mediaType).slice(0, 12),
  };
}

export async function fetchSeasonEpisodes(
  apiKey: string,
  tvId: number,
  seasonNumber: number,
): Promise<Episode[]> {
  if (!apiKey.trim()) return [];
  const data = await tmdbGet<{
    episodes?: Array<{
      id: number;
      season_number: number;
      episode_number: number;
      name: string;
      overview?: string;
      still_path?: string | null;
      runtime?: number | null;
      air_date?: string | null;
      vote_average?: number;
    }>;
  }>(apiKey, `/tv/${tvId}/season/${seasonNumber}`);

  return (data.episodes ?? []).map((ep) => ({
    id: ep.id,
    seasonNumber: ep.season_number,
    episodeNumber: ep.episode_number,
    name: ep.name,
    overview: ep.overview || "",
    stillPath: ep.still_path ?? null,
    runtime: ep.runtime ?? null,
    airDate: ep.air_date ?? null,
    voteAverage: typeof ep.vote_average === "number" ? ep.vote_average : 0,
  }));
}
