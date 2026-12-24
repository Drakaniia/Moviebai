import { mapList, runDetailSlot, tmdbGet, type TmdbRawItem } from "./tmdb-client.ts";
import { DEMO_DETAILS } from "./tmdb-data.ts";
import type { TmdbReleaseDatesCountry } from "./tmdb-quality.ts";
import type { UpcomingReleaseKind } from "./types.ts";
import {
  normalizeRegion,
  toIsoDate,
  upcomingWindowRange,
  type UpcomingItem,
  type UpcomingWindow,
} from "./upcoming.ts";

function addDaysIso(base: Date, days: number): string {
  return toIsoDate(new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + days)));
}

/**
 * Pick the best release date and kind for a country from TMDB /movie/{id}/release_dates.
 * Prefers the selected region, then US, then any region with a release >= today.
 */
export function pickRegionRelease(
  results: TmdbReleaseDatesCountry[] | undefined,
  region: string,
  fallbackDate: string,
  now = new Date(),
): { date: string; kind: UpcomingReleaseKind } {
  const today = toIsoDate(now);
  const target = normalizeRegion(region);
  const byCountry = new Map((results ?? []).map((c) => [(c.iso_3166_1 ?? "").toUpperCase(), c.release_dates ?? []]));

  const candidateLists = [
    byCountry.get(target),
    target !== "US" ? byCountry.get("US") : undefined,
    ...(results ?? []).map((c) => c.release_dates),
  ].filter((list): list is NonNullable<TmdbReleaseDatesCountry["release_dates"]> => Array.isArray(list) && list.length > 0);

  for (const list of candidateLists) {
    const dated = list
      .map((r) => ({ type: r.type ?? 0, date: (r.release_date ?? "").slice(0, 10) }))
      .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date))
      .sort((a, b) => a.date.localeCompare(b.date));

    const upcoming = dated.find((r) => r.date >= today && r.type >= 2 && r.type <= 6);
    if (upcoming) {
      return {
        date: upcoming.date,
        kind: upcoming.type === 2 || upcoming.type === 3 ? "cinema" : "digital",
      };
    }
  }

  return { date: fallbackDate.slice(0, 10), kind: "cinema" };
}

function demoUpcoming(region: string, now = new Date()): UpcomingItem[] {
  const offsets = [2, 5, 14, 38];
  const kinds: UpcomingReleaseKind[] = ["cinema", "digital", "cinema", "tv"];
  return DEMO_DETAILS.slice(0, 4).map((d, i) => ({
    ...d,
    mediaType: kinds[i] === "tv" ? "tv" : d.mediaType,
    releaseDate: addDaysIso(now, offsets[i]),
    releaseKind: kinds[i],
    region: normalizeRegion(region),
  }));
}

async function enrichRegionalDates(
  apiKey: string,
  items: UpcomingItem[],
  region: string,
  now: Date,
): Promise<UpcomingItem[]> {
  const top = items.slice(0, 12);
  const rest = items.slice(12);
  const enriched = await Promise.all(
    top.map((item) => {
      if (item.mediaType !== "movie") return Promise.resolve(item);
      return runDetailSlot(async () => {
        try {
          const data = await tmdbGet<{ results?: TmdbReleaseDatesCountry[] }>(
            apiKey,
            `/movie/${item.id}/release_dates`,
          );
          const picked = pickRegionRelease(data.results, region, item.releaseDate, now);
          return {
            ...item,
            releaseDate: picked.date || item.releaseDate,
            releaseKind: picked.kind,
            region,
          };
        } catch {
          return item;
        }
      });
    }),
  );
  return [...enriched, ...rest];
}

export async function fetchUpcomingCatalog(
  apiKey: string,
  opts: { region?: string; window?: UpcomingWindow } = {},
  now = new Date(),
): Promise<UpcomingItem[]> {
  const region = normalizeRegion(opts.region);
  const window = opts.window ?? "all";
  if (!apiKey.trim()) return demoUpcoming(region, now);

  const { from, to } = upcomingWindowRange(window, now);

  const [cinemaRes, digitalRes, tvRes] = await Promise.all([
    tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/discover/movie", {
      region,
      with_release_type: "2|3",
      "release_date.gte": from,
      "release_date.lte": to,
      sort_by: "popularity.desc",
    }),
    tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/discover/movie", {
      region,
      with_release_type: "4|5|6",
      "release_date.gte": from,
      "release_date.lte": to,
      sort_by: "popularity.desc",
    }),
    tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/discover/tv", {
      "first_air_date.gte": from,
      "first_air_date.lte": to,
      sort_by: "popularity.desc",
    }),
  ]);

  const seenMovies = new Set<number>();
  const combined: UpcomingItem[] = [];

  for (const item of mapList(cinemaRes.results, "movie")) {
    seenMovies.add(item.id);
    combined.push({ ...item, releaseKind: "cinema", region });
  }
  for (const item of mapList(digitalRes.results, "movie")) {
    if (seenMovies.has(item.id)) continue;
    seenMovies.add(item.id);
    combined.push({ ...item, releaseKind: "digital", region });
  }
  for (const item of mapList(tvRes.results, "tv")) {
    combined.push({ ...item, releaseKind: "tv", region });
  }

  return enrichRegionalDates(apiKey, combined, region, now);
}

export async function fetchHomeComingSoon(
  apiKey: string,
  region?: string,
  now = new Date(),
): Promise<UpcomingItem[]> {
  const norm = normalizeRegion(region);
  if (!apiKey.trim()) return demoUpcoming(norm, now);
  const from = toIsoDate(now);
  const to = addDaysIso(now, 45);
  try {
    const [cinemaRes, tvRes] = await Promise.all([
      tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/discover/movie", {
        region: norm,
        with_release_type: "2|3",
        "release_date.gte": from,
        "release_date.lte": to,
        sort_by: "popularity.desc",
      }),
      tmdbGet<{ results: TmdbRawItem[] }>(apiKey, "/discover/tv", {
        "first_air_date.gte": from,
        "first_air_date.lte": to,
        sort_by: "popularity.desc",
      }),
    ]);
    const cinema = mapList(cinemaRes.results, "movie").slice(0, 10).map((item) => ({
      ...item,
      releaseKind: "cinema" as const,
      region: norm,
    }));
    const tv = mapList(tvRes.results, "tv").slice(0, 6).map((item) => ({
      ...item,
      releaseKind: "tv" as const,
      region: norm,
    }));
    return [...cinema, ...tv].sort((a, b) => (a.releaseDate || "9999").localeCompare(b.releaseDate || "9999"));
  } catch {
    return [];
  }
}
