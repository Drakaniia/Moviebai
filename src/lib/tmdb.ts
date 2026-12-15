import { mapList, tmdbGet, type TmdbRawItem } from "./tmdb-client.ts";
import { DEMO_DETAILS, EXPLORE_CHANNELS, type ChannelItem } from "./tmdb-data.ts";
import type {
  CastMember,
  Episode,
  Genre,
  MediaDetail,
  MediaItem,
  MediaType,
  SeasonSummary,
} from "./types.ts";

export {
  COMMON_GENRES,
  DEMO_DETAILS,
  EXPLORE_CHANNELS,
  genreNames,
  type ChannelItem,
} from "./tmdb-data.ts";
export {
  dedupeMedia,
  isBearerToken,
  mapTmdbItem,
  tmdbImage,
} from "./tmdb-client.ts";
export {
  fetchMovieQuality,
  getCachedMovieQuality,
  qualityFromReleaseDates,
  tvQuality,
  type TmdbReleaseDatesCountry,
} from "./tmdb-quality.ts";
export {
  buildDiscoverParams,
  monthDateRange,
  periodStart,
  searchOrDiscover,
  type PeriodKey,
  type SearchFilterOptions,
  type SortKey,
} from "./tmdb-search.ts";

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
