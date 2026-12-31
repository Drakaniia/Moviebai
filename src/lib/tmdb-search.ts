import { dedupeMedia, mapList, runDetailSlot, tmdbGet, type TmdbRawItem } from "./tmdb-client.ts";
import { DEMO_DETAILS } from "./tmdb-data.ts";
import { cacheMovieQuality, fetchMovieQuality, tvQuality } from "./tmdb-quality.ts";
import type { MediaItem, MediaType } from "./types.ts";

export interface SearchFilterOptions {
  query: string;
  mediaType: "all" | MediaType;
  genreId?: number;
  country?: string;
  language?: string;
  minRating?: number;
  certification?: string;
  runtime?: RuntimeKey;
  personId?: number;
  year?: string;
  month?: number;
  providerId?: number;
  companyIds?: number[];
  sort?: SortKey;
  period?: PeriodKey;
  hdOnly?: boolean;
}

export type SortKey = "popular" | "views" | "rating";
export type PeriodKey = "all" | "week" | "month" | "year";
export type RuntimeKey = "all" | "short" | "medium" | "long";

/** Matches standard IMDb title IDs (e.g. tt0111161). */
export function isImdbId(query: string): boolean {
  return /^tt\d{6,10}$/i.test(query.trim());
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
  const minVotes = opts.sort === "rating" ? (since || monthRange ? 20 : 200) : opts.minRating ? 50 : undefined;
  const params: Record<string, string | number | undefined> = {
    sort_by: sortBy,
    // Without a vote floor, rating sort/filter is topped by titles with a single 10/10 vote.
    "vote_count.gte": minVotes,
    "vote_average.gte": opts.minRating && opts.minRating > 0 ? opts.minRating : undefined,
    with_genres: opts.genreId,
    with_origin_country: opts.country?.trim().toUpperCase() || undefined,
    with_original_language: opts.language?.trim().toLowerCase() || undefined,
    // TMDB v3 discover supports certification on movies only.
    certification_country: targetType === "movie" && opts.certification ? "US" : undefined,
    certification: targetType === "movie" && opts.certification ? opts.certification : undefined,
    "with_runtime.lte": opts.runtime === "short" ? 90 : opts.runtime === "medium" ? 150 : undefined,
    "with_runtime.gte": opts.runtime === "medium" ? 90 : opts.runtime === "long" ? 150 : undefined,
    with_watch_providers: opts.providerId,
    watch_region: opts.providerId ? "US" : undefined,
    with_companies: opts.companyIds?.join("|") || undefined,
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
  signal?: AbortSignal,
): Promise<{ items: MediaItem[]; isDemo: boolean; hasMore: boolean }> {
  const q = opts.query.trim();
  const companies = opts.companyIds ?? [];
  const country = opts.country?.trim().toUpperCase() || undefined;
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
    const imdbQuery = isImdbId(q) ? q.toLowerCase() : null;
    const filtered = DEMO_DETAILS.filter((item) => {
      // All four open movies in the demo catalog are Blender Foundation (NL) productions.
      if (companies.length && !companies.includes(6908)) return false;
      if (country && country !== "NL") return false;
      if (opts.personId && !item.cast.some((c) => c.id === opts.personId)) return false;
      if (opts.mediaType !== "all" && item.mediaType !== opts.mediaType) return false;
      if (opts.genreId && !item.genreIds.includes(opts.genreId)) return false;
      if (opts.minRating && item.voteAverage < opts.minRating) return false;
      if (opts.runtime === "short" && (item.runtime ?? 0) > 90) return false;
      if (opts.runtime === "medium" && ((item.runtime ?? 0) < 90 || (item.runtime ?? 0) > 150)) return false;
      if (opts.runtime === "long" && (item.runtime ?? 0) < 150) return false;
      if (!matchesDate(item.releaseDate, since)) return false;
      if (imdbQuery) return item.imdbId?.toLowerCase() === imdbQuery;
      if (q && !`${item.title} ${item.overview}`.toLowerCase().includes(q.toLowerCase())) {
        return false;
      }
      return true;
    }).map((item) => ({ ...item, quality: "hd" as const }));
    if (opts.sort === "rating") filtered.sort((a, b) => b.voteAverage - a.voteAverage);
    return { items: filtered, isDemo: true, hasMore: false };
  }

  if (q && isImdbId(q)) {
    const found = await tmdbGet<{ movie_results?: TmdbRawItem[]; tv_results?: TmdbRawItem[] }>(
      apiKey,
      `/find/${q.toLowerCase()}`,
      { external_source: "imdb_id" },
    );
    let items = [
      ...(opts.mediaType === "tv" ? [] : mapList(found.movie_results, "movie")),
      ...(opts.mediaType === "movie" ? [] : mapList(found.tv_results, "tv")),
    ];
    if (opts.genreId) items = items.filter((i) => i.genreIds.includes(opts.genreId!));
    if (opts.minRating) items = items.filter((i) => i.voteAverage >= opts.minRating!);
    return { items, isDemo: false, hasMore: false };
  }

  if (opts.personId && !q) {
    if (page > 1) return { items: [], isDemo: false, hasMore: false };
    const credits = await tmdbGet<{
      cast?: Array<TmdbRawItem & { popularity?: number }>;
      crew?: Array<TmdbRawItem & { popularity?: number }>;
    }>(apiKey, `/person/${opts.personId}/combined_credits`);
    const combined = [...(credits.cast ?? []), ...(credits.crew ?? [])]
      .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    let items = dedupeMedia(mapList(combined));
    if (opts.mediaType !== "all") items = items.filter((i) => i.mediaType === opts.mediaType);
    if (opts.genreId) items = items.filter((i) => i.genreIds.includes(opts.genreId!));
    if (opts.minRating) items = items.filter((i) => i.voteAverage >= opts.minRating!);
    if (monthRange || opts.year) items = items.filter((i) => matchesDate(i.releaseDate));
    if (opts.sort === "rating") items.sort((a, b) => b.voteAverage - a.voteAverage);
    return { items, isDemo: false, hasMore: false };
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
    if (opts.minRating) {
      items = items.filter((i) => i.voteAverage >= opts.minRating!);
    }
    if (monthRange || opts.year) {
      items = items.filter((i) => matchesDate(i.releaseDate));
    }
    // Title search omits production credits (and movies omit origin_country). Check only remaining candidates.
    if (companies.length || country) {
      const rawOrigins = new Map<string, string[]>();
      for (const raw of data.results ?? []) {
        const type = raw.media_type === "movie" || raw.media_type === "tv"
          ? raw.media_type
          : opts.mediaType === "all" ? undefined : opts.mediaType;
        if (type && Array.isArray(raw.origin_country) && raw.origin_country.length > 0) {
          rawOrigins.set(`${type}:${raw.id}`, raw.origin_country);
        }
      }
      const matches = await Promise.all(items.map((item) => {
        const inlineCountries = rawOrigins.get(`${item.mediaType}:${item.id}`);
        if (!companies.length && country && inlineCountries) {
          return Promise.resolve(inlineCountries.includes(country));
        }
        return runDetailSlot(async () => {
          signal?.throwIfAborted();
          const detail = await tmdbGet<{
            production_companies?: { id: number }[];
            origin_country?: string[];
            production_countries?: { iso_3166_1: string }[];
          }>(apiKey, `/${item.mediaType}/${item.id}`);
          if (companies.length && !detail.production_companies?.some(({ id }) => companies.includes(id))) {
            return false;
          }
          if (country) {
            const countries = detail.origin_country?.length
              ? detail.origin_country
              : (detail.production_countries ?? []).map((c) => c.iso_3166_1);
            if (!countries.includes(country)) return false;
          }
          return true;
        });
      }));
      items = items.filter((_, i) => matches[i]);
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
        if (targetType === "movie") cacheMovieQuality(item.id, "hd");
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
