import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EXPLORE_CHANNELS,
  HOME_COLLECTIONS,
  buildDiscoverParams,
  clearTmdbCache,
  fetchExploreChannels,
  fetchHomeCollection,
  fetchMediaDetail,
  fetchPersonDetail,
  genreNames,
  isBearerToken,
  isImdbId,
  mapCast,
  mapCrew,
  mapTmdbItem,
  monthDateRange,
  periodStart,
  pickCertification,
  pickTrailerKey,
  qualityFromReleaseDates,
  searchOrDiscover,
  tmdbImage,
  tvQuality,
} from "./tmdb.ts";

describe("tmdb helpers", () => {
  it("distinguishes v3 API keys from v4 bearer tokens", () => {
    assert.equal(isBearerToken("1234567890abcdef1234567890abcdef"), false);
    assert.equal(isBearerToken("eyJhbGciOiJIUzI1NiJ9.payload.sig"), true);
  });

  it("merges repeated TMDB cast entries so cast ids stay unique", () => {
    const cast = mapCast([
      { id: 1, name: "A", character: "Vision" },
      { id: 2, name: "B" },
      { id: 1, name: "A", character: "White Vision" },
    ]);
    assert.deepEqual(cast.map((c) => [c.id, c.character]), [[1, "Vision / White Vision"], [2, ""]]);
  });

  it("maps TMDB movie and TV payloads consistently", () => {
    const tv = mapTmdbItem({
      id: 1396,
      media_type: "tv",
      name: "Breaking Bad",
      first_air_date: "2008-01-20",
      vote_average: 8.9,
      poster_path: "/poster.jpg",
    });
    assert.equal(tv?.title, "Breaking Bad");
    assert.equal(tv?.mediaType, "tv");
    assert.equal(tmdbImage(tv?.posterPath, "w500"), "https://image.tmdb.org/t/p/w500/poster.jpg");
    assert.equal(tmdbImage("https://cdn.example/a.jpg"), "https://cdn.example/a.jpg");
  });

  it("maps genre IDs to deduplicated names up to limit", () => {
    assert.deepEqual(genreNames([28, 878, 28, 10765, 35], 3), ["Action", "Sci-Fi", "Sci-Fi & Fantasy"]);
    assert.deepEqual(genreNames([999999]), []);
  });

  it("picks official YouTube trailer first, then any YouTube trailer or video", () => {
    assert.equal(
      pickTrailerKey([
        { key: "t1", site: "YouTube", type: "Teaser" },
        { key: "t2", site: "YouTube", type: "Trailer", official: false },
        { key: "t3", site: "YouTube", type: "Trailer", official: true },
      ]),
      "t3",
    );
    assert.equal(pickTrailerKey([{ key: "v1", site: "Vimeo", type: "Trailer" }]), null);
    assert.equal(pickTrailerKey(undefined), null);
  });
});

describe("home collections", () => {
  it("defines the 6 core collections plus franchise presets and merges multi-request results", async () => {
    const labels = HOME_COLLECTIONS.map((c) => c.label);
    for (const expected of [
      "New Movies",
      "Top 250 Movies",
      "Top 250 TV",
      "Trending Today",
      "K-Drama",
      "Popular Shows",
      "Popular Movies",
      "Best 2026 Movies",
      "Marvel",
    ]) {
      assert.ok(labels.includes(expected), `missing collection ${expected}`);
    }
    assert.ok((await fetchHomeCollection("", "marvel")).length > 0);

    const realFetch = globalThis.fetch;
    const paths: string[] = [];
    globalThis.fetch = (async (url: string) => {
      const u = new URL(url);
      paths.push(u.pathname);
      const isTv = u.pathname.includes("/tv");
      return new Response(
        JSON.stringify({
          results: [{ id: isTv ? 2 : 1, title: isTv ? undefined : "Movie", name: isTv ? "Series" : undefined }],
        }),
      );
    }) as typeof fetch;
    try {
      const marvel = await fetchHomeCollection("key", "marvel");
      assert.deepEqual(
        marvel.map((i) => `${i.mediaType}:${i.id}`),
        ["movie:1", "tv:2"],
      );
      assert.ok(paths.includes("/3/discover/movie") && paths.includes("/3/discover/tv"));
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("explore channels", () => {
  it("defines all 14 streaming channels plus Marvel with valid TMDB IDs", async () => {
    assert.equal(EXPLORE_CHANNELS.length, 15);
    assert.ok(EXPLORE_CHANNELS.every((c) => Boolean(c.providerId || c.companyId)));
    const fallback = await fetchExploreChannels("");
    assert.equal(fallback.length, 15);
  });
});

describe("periodStart", () => {
  it("returns the window start date, or undefined for all time", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    assert.equal(periodStart("week", now), "2026-12-04");
    assert.equal(periodStart("month", now), "2026-11-11");
    assert.equal(periodStart("year", now), "2025-12-11");
    assert.equal(periodStart("all", now), undefined);
    assert.equal(periodStart(undefined, now), undefined);
  });
});

describe("buildDiscoverParams", () => {
  it("maps views/rating/popular sorts and lets explicit year override period", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    const views = buildDiscoverParams("movie", { query: "", mediaType: "movie", sort: "views", period: "month" }, now);
    assert.equal(views.sort_by, "vote_count.desc");
    assert.equal(views["primary_release_date.gte"], "2026-11-11");
    assert.equal(views["primary_release_date.lte"], "2026-12-11");

    const ratedYear = buildDiscoverParams("tv", { query: "", mediaType: "tv", sort: "rating", period: "week", year: "2022" }, now);
    assert.equal(ratedYear.sort_by, "vote_average.desc");
    assert.equal(ratedYear["vote_count.gte"], 200);
    assert.equal(ratedYear.first_air_date_year, "2022");
    assert.equal(ratedYear["first_air_date.gte"], undefined);

    const byMonth = buildDiscoverParams("movie", { query: "", mediaType: "movie", month: 2, year: "2024", hdOnly: true }, now);
    assert.equal(byMonth["primary_release_date.gte"], "2024-02-01");
    assert.equal(byMonth["primary_release_date.lte"], "2024-02-29");
    assert.equal(byMonth.primary_release_year, undefined);
    assert.equal(byMonth.with_release_type, "4|5|6");
    assert.equal(byMonth["release_date.lte"], "2026-12-11");

    const tvHdMonth = buildDiscoverParams("tv", { query: "", mediaType: "tv", month: 12, hdOnly: true }, now);
    assert.equal(tvHdMonth["first_air_date.gte"], "2026-12-01");
    assert.equal(tvHdMonth["first_air_date.lte"], "2026-12-11");

    assert.equal(buildDiscoverParams("movie", { query: "", mediaType: "movie", country: "kr" }, now).with_origin_country, "KR");
    assert.equal(buildDiscoverParams("tv", { query: "", mediaType: "tv", country: "" }, now).with_origin_country, undefined);

    const imdbFilters = buildDiscoverParams(
      "movie",
      { query: "", mediaType: "movie", language: "KO", minRating: 8, certification: "R", runtime: "medium" },
      now,
    );
    assert.equal(imdbFilters.with_original_language, "ko");
    assert.equal(imdbFilters["vote_average.gte"], 8);
    assert.equal(imdbFilters["vote_count.gte"], 50);
    assert.equal(imdbFilters.certification_country, "US");
    assert.equal(imdbFilters.certification, "R");
    assert.equal(imdbFilters["with_runtime.gte"], 90);
    assert.equal(imdbFilters["with_runtime.lte"], 150);

    const tvCert = buildDiscoverParams("tv", { query: "", mediaType: "tv", certification: "R", runtime: "long" }, now);
    assert.equal(tvCert.certification, undefined);
    assert.equal(tvCert.certification_country, undefined);
    assert.equal(tvCert["with_runtime.gte"], 150);
  });
});

describe("IMDb-style helpers", () => {
  it("detects IMDb title IDs and routes /find lookups", async () => {
    assert.equal(isImdbId("tt0111161"), true);
    assert.equal(isImdbId("  TT12345678  "), true);
    assert.equal(isImdbId("dune"), false);
    assert.equal(isImdbId("tt123"), false);

    const demoMatch = await searchOrDiscover("", { query: "tt2285752", mediaType: "all" });
    assert.deepEqual(demoMatch.items.map((i) => i.title), ["Tears of Steel"]);

    clearTmdbCache();
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      const u = new URL(url);
      if (u.pathname === "/3/find/tt0111161") {
        assert.equal(u.searchParams.get("external_source"), "imdb_id");
        return new Response(JSON.stringify({
          movie_results: [{ id: 278, title: "Shawshank", vote_average: 8.7 }],
          tv_results: [],
        }));
      }
      return new Response(JSON.stringify({ movie_results: [], tv_results: [] }));
    }) as typeof fetch;
    try {
      const found = await searchOrDiscover("key", { query: "tt0111161", mediaType: "all" });
      assert.deepEqual(found.items.map((i) => `${i.mediaType}:${i.id}`), ["movie:278"]);
    } finally {
      globalThis.fetch = realFetch;
      clearTmdbCache();
    }
  });

  it("maps crew roles, picks US certifications, and loads detail & person extras", async () => {
    const crew = mapCrew(
      [
        { id: 10, name: "Jane", job: "Director" },
        { id: 10, name: "Jane", job: "Writer" },
        { id: 11, name: "Bob", job: "Gaffer" },
      ],
      [{ id: 12, name: "Alex" }],
    );
    assert.deepEqual(crew.map((c) => [c.id, c.job]), [[12, "Creator"], [10, "Director / Writer"]]);

    assert.equal(
      pickCertification({
        release_dates: {
          results: [
            { iso_3166_1: "GB", release_dates: [{ certification: "15" }] },
            { iso_3166_1: "US", release_dates: [{ certification: "" }, { certification: "PG-13" }] },
          ],
        },
      }, "movie"),
      "PG-13",
    );
    assert.equal(
      pickCertification({
        content_ratings: {
          results: [{ iso_3166_1: "US", rating: "TV-MA" }],
        },
      }, "tv"),
      "TV-MA",
    );

    clearTmdbCache();
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      const u = new URL(url);
      if (u.pathname === "/3/movie/42") {
        assert.match(u.searchParams.get("append_to_response") ?? "", /release_dates/);
        return new Response(JSON.stringify({
          id: 42,
          title: "Sample",
          imdb_id: "tt0000042",
          production_countries: [{ iso_3166_1: "US" }],
          production_companies: [{ id: 3, name: "Pixar", logo_path: "/p.png" }],
          release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ certification: "PG" }] }] },
          credits: { cast: [], crew: [{ id: 9, name: "Dir", job: "Director" }] },
        }));
      }
      if (u.pathname === "/3/person/9" || u.pathname === "/3/person/9/combined_credits") {
        return new Response(JSON.stringify({
          id: 9,
          name: "Dir",
          known_for_department: "Directing",
          combined_credits: {
            cast: [{ id: 1, media_type: "movie", title: "Alpha", popularity: 5 }],
            crew: [{ id: 1, media_type: "movie", title: "Alpha", popularity: 5 }, { id: 2, media_type: "tv", name: "Beta", popularity: 10 }],
          },
          cast: [{ id: 1, media_type: "movie", title: "Alpha", popularity: 5 }],
          crew: [{ id: 2, media_type: "tv", name: "Beta", popularity: 10 }],
        }));
      }
      return new Response("{}");
    }) as typeof fetch;
    try {
      const detail = await fetchMediaDetail("key", "movie", 42);
      assert.equal(detail.certification, "PG");
      assert.deepEqual(detail.originCountries, ["US"]);
      assert.deepEqual(detail.productionCompanies?.map((c) => c.id), [3]);
      assert.deepEqual(detail.crew?.map((c) => c.name), ["Dir"]);

      const person = await fetchPersonDetail("key", 9);
      assert.deepEqual(person?.credits.map((i) => `${i.mediaType}:${i.id}`), ["tv:2", "movie:1"]);

      const byPerson = await searchOrDiscover("key", { query: "", mediaType: "movie", personId: 9 });
      assert.deepEqual(byPerson.items.map((i) => `${i.mediaType}:${i.id}`), ["movie:1"]);
    } finally {
      globalThis.fetch = realFetch;
      clearTmdbCache();
    }
  });
});

describe("searchOrDiscover country filter", () => {
  it("filters text search by origin_country and reuses inline TV origins or one shared detail fetch", async () => {
    clearTmdbCache();
    const realFetch = globalThis.fetch;
    const paths: string[] = [];
    globalThis.fetch = (async (url: string) => {
      const u = new URL(url);
      paths.push(u.pathname);
      if (u.pathname === "/3/search/multi") {
        return new Response(JSON.stringify({
          results: [
            { id: 1, media_type: "tv", name: "KR Show", origin_country: ["KR"] },
            { id: 2, media_type: "tv", name: "US Show", origin_country: ["US"] },
            { id: 3, media_type: "movie", title: "KR Movie" },
            { id: 4, media_type: "movie", title: "JP Movie" },
          ],
          total_pages: 1,
        }));
      }
      if (u.pathname === "/3/movie/3") {
        return new Response(JSON.stringify({
          origin_country: ["KR"],
          production_companies: [{ id: 10 }],
        }));
      }
      if (u.pathname === "/3/movie/4") {
        return new Response(JSON.stringify({
          production_countries: [{ iso_3166_1: "JP" }],
          production_companies: [{ id: 20 }],
        }));
      }
      if (u.pathname === "/3/tv/1") {
        return new Response(JSON.stringify({
          origin_country: ["KR"],
          production_companies: [{ id: 10 }],
        }));
      }
      if (u.pathname === "/3/tv/2") {
        return new Response(JSON.stringify({
          origin_country: ["US"],
          production_companies: [{ id: 10 }],
        }));
      }
      return new Response(JSON.stringify({ results: [], total_pages: 1 }));
    }) as typeof fetch;
    try {
      const demoNone = await searchOrDiscover("", { query: "", mediaType: "all", country: "KR" });
      assert.equal(demoNone.items.length, 0);
      const demoNl = await searchOrDiscover("", { query: "", mediaType: "all", country: "nl" });
      assert.ok(demoNl.items.length > 0);

      const res = await searchOrDiscover("key", { query: "show", mediaType: "all", country: "KR" });
      assert.deepEqual(res.items.map((i) => `${i.mediaType}:${i.id}`), ["tv:1", "movie:3"]);
      assert.ok(!paths.includes("/3/tv/1") && !paths.includes("/3/tv/2"), "skips detail calls for inline TV origins");

      clearTmdbCache();
      paths.length = 0;
      const combined = await searchOrDiscover("key", {
        query: "show",
        mediaType: "all",
        country: "KR",
        companyIds: [10],
      });
      assert.deepEqual(combined.items.map((i) => `${i.mediaType}:${i.id}`), ["tv:1", "movie:3"]);
      assert.equal(paths.filter((p) => p === "/3/movie/3").length, 1, "shares one detail fetch for company and country");

      const jp = await searchOrDiscover("key", { query: "show", mediaType: "all", country: "JP" });
      assert.deepEqual(jp.items.map((i) => `${i.mediaType}:${i.id}`), ["movie:4"]);
    } finally {
      globalThis.fetch = realFetch;
      clearTmdbCache();
    }
  });
});

describe("searchOrDiscover paging", () => {
  it("forwards page and reports hasMore from total_pages", async () => {
    const realFetch = globalThis.fetch;
    const pages: string[] = [];
    globalThis.fetch = (async (url: string) => {
      const u = new URL(url);
      pages.push(`${u.pathname}:${u.searchParams.get("page")}`);
      const total = u.pathname.endsWith("/tv") ? 3 : 2;
      return new Response(JSON.stringify({ results: [{ id: 1, title: "A" }], total_pages: total }));
    }) as typeof fetch;
    try {
      const opts = { query: "", mediaType: "movie" as const };
      assert.equal((await searchOrDiscover("key", opts, 1)).hasMore, true);
      assert.equal((await searchOrDiscover("key", opts, 2)).hasMore, false);
      const all = await searchOrDiscover("key", { query: "", mediaType: "all" }, 2);
      assert.equal(all.hasMore, true, "tv still has page 3");
      const search = await searchOrDiscover("key", { query: "x", mediaType: "movie" }, 2);
      assert.equal(search.hasMore, false);
      assert.ok(pages.includes("/3/discover/movie:2") && pages.includes("/3/search/movie:2"));
      assert.equal((await searchOrDiscover("", opts, 1)).hasMore, false);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("monthDateRange & quality status", () => {
  it("computes month date ranges with leap years and current-year fallback", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    assert.deepEqual(monthDateRange(2, "2024", now), { start: "2024-02-01", end: "2024-02-29" });
    assert.deepEqual(monthDateRange(2, "2025", now), { start: "2025-02-01", end: "2025-02-28" });
    assert.deepEqual(monthDateRange(7, undefined, now), { start: "2026-07-01", end: "2026-07-31" });
    assert.equal(monthDateRange(0, "2026", now), undefined);
    assert.equal(monthDateRange(13, "2026", now), undefined);
  });

  it("classifies HD, CAM, and unreleased titles from TMDB release dates", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    assert.equal(
      qualityFromReleaseDates(
        [{ iso_3166_1: "US", release_dates: [{ type: 3, release_date: "2026-10-01T00:00:00Z" }, { type: 4, release_date: "2026-11-15T00:00:00Z" }] }],
        "2026-10-01",
        now,
      ),
      "hd",
    );
    assert.equal(
      qualityFromReleaseDates(
        [{ iso_3166_1: "US", release_dates: [{ type: 3, release_date: "2026-12-01T00:00:00Z" }, { type: 4, release_date: "2027-01-15T00:00:00Z" }] }],
        "2026-12-01",
        now,
      ),
      "cam",
    );
    assert.equal(
      qualityFromReleaseDates(
        [{ iso_3166_1: "US", release_dates: [{ type: 3, release_date: "2027-03-01T00:00:00Z" }] }],
        "2027-03-01",
        now,
      ),
      null,
    );
    assert.equal(tvQuality("2026-12-01", now), "hd");
    assert.equal(tvQuality("2026-12-20", now), null);
    assert.equal(tvQuality("", now), null);
  });
});

describe("tmdb request cache", () => {
  it("deduplicates concurrent requests and caches responses until cleared", async () => {
    clearTmdbCache();
    const realFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(JSON.stringify({ results: [{ id: 99, title: "Cached" }] }));
    }) as typeof fetch;
    try {
      const [a, b] = await Promise.all([
        fetchHomeCollection("cache-key", "popular-movies"),
        fetchHomeCollection("cache-key", "popular-movies"),
      ]);
      const c = await fetchHomeCollection("cache-key", "popular-movies");
      assert.equal(calls, 1);
      assert.equal(a[0].id, 99);
      assert.equal(b[0].id, 99);
      assert.equal(c[0].id, 99);
      clearTmdbCache();
      await fetchHomeCollection("cache-key", "popular-movies");
      assert.equal(calls, 2);
    } finally {
      globalThis.fetch = realFetch;
      clearTmdbCache();
    }
  });
});
