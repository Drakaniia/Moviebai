import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  appendProvidersToSource,
  checkServerHealth,
  dedupeAgainstOpenPrs,
  extractCandidates,
  extractTemplatesFromText,
  parseExistingProviders,
} from "./sync-servers.mjs";

const SAMPLE_FILE = `import type { SourceProvider } from "./types.ts";

export const DEFAULT_PROVIDERS: readonly SourceProvider[] = [
  {
    id: "builtin-vidfast",
    name: "Server 1 · VidFast",
    type: "embed-template",
    url: "https://vidfast.vc/movie/{tmdbId}",
    tvUrl: "https://vidfast.vc/tv/{tmdbId}/{season}/{episode}",
    enabled: true,
  },
];
`;

describe("sync-servers", () => {
  it("parses existing IDs, URLs, and max server number", () => {
    const parsed = parseExistingProviders(SAMPLE_FILE);
    assert.ok(parsed.ids.has("builtin-vidfast"));
    assert.ok(parsed.urls.has("vidfast.vc/movie/{tmdbid}"));
    assert.equal(parsed.maxServerNum, 1);
  });

  it("extracts candidates from target-keyed or flat feeds", () => {
    const keyed = extractCandidates(
      { moviebai: [{ name: "NewHost", url: "https://newhost.example/movie/{tmdbId}" }] },
      "moviebai",
    );
    assert.equal(keyed.length, 1);
    assert.equal(keyed[0].id, "builtin-newhost");
    assert.equal(keyed[0].label, "NewHost");

    const invalid = extractCandidates([{ name: "Bad", url: "ftp://nope.example" }], "moviebai");
    assert.equal(invalid.length, 0);
  });

  it("extracts and pairs movie/tv templates from community docs", () => {
    const md = [
      "Movie: https://alphaembed.xyz/embed/movie/${tmdb_id}",
      "TV: https://alphaembed.xyz/embed/tv/${tmdb_id}/${s}/${e}",
      "Ignore: https://github.com/org/repo/movie/{tmdbId}",
    ].join("\n");
    const found = extractTemplatesFromText(md, "moviebai");
    assert.equal(found.length, 1);
    assert.equal(found[0].id, "builtin-alphaembed");
    assert.equal(found[0].url, "https://alphaembed.xyz/embed/movie/{tmdbId}");
    assert.equal(found[0].tvUrl, "https://alphaembed.xyz/embed/tv/{tmdbId}/{season}/{episode}");
  });

  it("extracts anime templates from community docs", () => {
    const md = "Sub: https://anihost.example/stream/ani/${anilist_id}/${ep}/sub";
    const found = extractTemplatesFromText(md, "animebai");
    assert.equal(found.length, 1);
    assert.equal(found[0].url, "https://anihost.example/stream/ani/{anilistId}/1/sub");
    assert.equal(found[0].tvUrl, "https://anihost.example/stream/ani/{anilistId}/{episode}/sub");
    assert.equal(found[0].label, "Anihost (Sub)");
  });

  it("dedupes candidates already mentioned in open PRs", () => {
    const candidates = [
      { id: "builtin-alpha", label: "Alpha", url: "https://alpha.example/m/{tmdbId}" },
      { id: "builtin-beta", label: "Beta", url: "https://beta.example/m/{tmdbId}" },
    ];
    const filtered = dedupeAgainstOpenPrs(candidates, [
      { title: "chore: add player server builtin-alpha", body: "" },
    ]);
    assert.deepEqual(filtered.map((c) => c.id), ["builtin-beta"]);
  });

  it("enforces strict HTTP 200 + player marker health check", async () => {
    const cand = { id: "builtin-x", label: "X", url: "https://x.example/movie/{tmdbId}" };
    const ok = await checkServerHealth(cand, { tmdbId: 550 }, async () => new Response("<html><video/></html>", { status: 200 }));
    assert.equal(ok.ok, true);

    const noPlayer = await checkServerHealth(cand, { tmdbId: 550 }, async () => new Response("<html><body>Hello</body></html>", { status: 200 }));
    assert.equal(noPlayer.ok, false);

    const redirect = await checkServerHealth(cand, { tmdbId: 550 }, async () => new Response("<html><video/></html>", { status: 302 }));
    assert.equal(redirect.ok, false);

    const parked = await checkServerHealth(cand, { tmdbId: 550 }, async () => new Response("This domain for sale <video/>", { status: 200 }));
    assert.equal(parked.ok, false);
  });

  it("appends new providers using repo format", () => {
    const next = appendProvidersToSource(
      SAMPLE_FILE,
      [{ id: "builtin-newhost", label: "NewHost", url: "https://newhost.example/movie/{tmdbId}" }],
      1,
    );
    assert.match(next, /id: "builtin-newhost"/);
    assert.match(next, /name: "Server 2 · NewHost"/);
    assert.match(next, /enabled: true,/);
    assert.ok(next.trimEnd().endsWith("];"));
  });
});
