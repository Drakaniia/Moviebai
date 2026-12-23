import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
import { FEATURED_STUDIOS, readCompanyIds, searchStudios } from "./studios.ts";
import { buildDiscoverParams, searchOrDiscover } from "./tmdb-search.ts";

describe("studio filters", () => {
  it("ships a distinct logo for each featured company and leads with the requested studios", () => {
    assert.deepEqual(FEATURED_STUDIOS.slice(0, 5).map((s) => s.id), [4, 41077, 33, 174, 3]);
    assert.equal(new Set(FEATURED_STUDIOS.map((s) => s.id)).size, FEATURED_STUDIOS.length);
    for (const studio of FEATURED_STUDIOS) {
      assert.ok(existsSync(new URL(`../../static${studio.logo}`, import.meta.url)), studio.name);
    }
  });

  it("restores legacy channel links, deduplicates companies and ignores invalid IDs", () => {
    assert.deepEqual(readCompanyIds(new URLSearchParams("company=420&channel=Marvel")), [420]);
    const params = new URLSearchParams("company=4&company=3&company=4&company=0&company=-1&company=bad");
    assert.deepEqual(readCompanyIds(params), [4, 3]);
  });

  it("matches any company alongside other filters for movie and TV discovery", () => {
    for (const type of ["movie", "tv"] as const) {
      const opts = { query: "", mediaType: type, genreId: 16, providerId: 8, companyIds: [3, 4] };
      const params = buildDiscoverParams(type, opts);
      assert.equal(params.with_companies, "3|4");
      assert.equal(params.with_genres, 16);
      assert.equal(params.with_watch_providers, 8);
      assert.equal(buildDiscoverParams(type, { ...opts, companyIds: [] }).with_companies, undefined);
    }
  });

  it("searches company names separately and supports missing logos", async (t) => {
    t.mock.method(globalThis, "fetch", async (url: string) => {
      assert.equal(new URL(url).pathname, "/3/search/company");
      assert.equal(new URL(url).searchParams.get("query"), "indie");
      assert.equal(new URL(url).searchParams.get("page"), "2");
      return Response.json({ total_pages: 3, results: [{ id: 123, name: "Indie", logo_path: null }] });
    });
    assert.deepEqual(await searchStudios("key", "indie", 2), {
      studios: [{ id: 123, name: "Indie", logo: null }],
      hasMore: true,
    });
  });

  it("checks production credits on title searches after genre filtering and keeps paging available", async (t) => {
    const paths: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
      const path = new URL(url).pathname;
      paths.push(path);
      if (path === "/3/search/multi") {
        return Response.json({
          total_pages: 3,
          results: [
            { id: 1, media_type: "movie", genre_ids: [16] },
            { id: 2, media_type: "tv", genre_ids: [16] },
            { id: 3, media_type: "movie", genre_ids: [28] },
          ],
        });
      }
      return Response.json({ production_companies: [{ id: path === "/3/tv/2" ? 4 : 33 }] });
    });
    const opts = { query: "story", mediaType: "all" as const, genreId: 16, companyIds: [3, 4] };
    const result = await searchOrDiscover("key", opts);
    assert.deepEqual(result.items.map((item) => item.id), [2]);
    assert.deepEqual(paths, ["/3/search/multi", "/3/movie/1", "/3/tv/2"]);
    const empty = await searchOrDiscover("key", { ...opts, companyIds: [3] });
    assert.equal(empty.items.length, 0);
    assert.ok(empty.hasMore);
  });

  it("only matches Blender Foundation credits in demo mode", async () => {
    const opts = { query: "", mediaType: "movie" as const };
    assert.equal((await searchOrDiscover("", { ...opts, companyIds: [4] })).items.length, 0);
    assert.equal((await searchOrDiscover("", { ...opts, companyIds: [6908] })).items.length, 4);
  });
});
