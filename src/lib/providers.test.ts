import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_PROVIDERS } from "./default-providers.ts";
import {
  detectStreamKind,
  expandEmbedTemplate,
  isEmbedFailure,
  isHttpUrl,
  parseEmbedProgress,
  parseStremioStreams,
  pickNextHealthySource,
  prioritizeDefaultServer,
  rankStreamsByHealth,
  resolveAllStreams,
  resolveProviderStreams,
} from "./providers.ts";
import { loadSettings, saveSettings, type StorageLike } from "./storage.ts";

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe("automatic servers", () => {
  it("loads defaults on a fresh install and preserves saved disabled servers", () => {
    const store = memoryStorage();
    const settings = loadSettings(store);
    assert.equal(settings.providers.length, DEFAULT_PROVIDERS.length);
    settings.providers[0].enabled = false;
    saveSettings(settings, store);
    assert.equal(loadSettings(store).providers[0].enabled, false);
    assert.equal(loadSettings(memoryStorage()).providers[0].enabled, true);
  });

  it("resolves movie and episode servers without per-title setup", async () => {
    const providers = DEFAULT_PROVIDERS.map((p) => ({ ...p }));
    const movie = await resolveAllStreams(providers, {
      tmdbId: 550, imdbId: "tt0137523", mediaType: "movie", title: "Fight Club",
    }, false);
    assert.deepEqual(movie.streams.slice(0, 3).map((s) => s.url), [
      "https://vidfast.vc/movie/550",
      "https://vidapi.xyz/embed/movie/tt0137523",
      "https://sv2.nontongo.stream/soap/movie/tt0137523",
    ]);
    const episode = await resolveAllStreams(providers, {
      tmdbId: 1396, imdbId: "tt0903747", mediaType: "tv", title: "Breaking Bad",
      season: 2, episode: 5,
    }, false);
    assert.deepEqual(episode.streams.slice(0, 3).map((s) => s.url), [
      "https://vidfast.vc/tv/1396/2/5",
      "https://vidapi.xyz/embed/tv/tt0903747/2/5",
      "https://sv2.nontongo.stream/soap/tv/tt0903747/2/5",
    ]);
    assert.deepEqual(
      ["builtin-vidnest-embed", "builtin-vidzee-embed", "builtin-vidrock-embed"]
        .map((id) => movie.streams.find((s) => s.id === id)?.url),
      [
        "https://vidnest.fun/movie/550",
        "https://player.vidzee.wtf/embed/movie/550",
        "https://vidrock.net/movie/550",
      ],
    );
    assert.deepEqual(
      ["builtin-vidnest-embed", "builtin-vidzee-embed", "builtin-vidrock-embed"]
        .map((id) => episode.streams.find((s) => s.id === id)?.url),
      [
        "https://vidnest.fun/tv/1396/2/5",
        "https://player.vidzee.wtf/embed/tv/1396/2/5",
        "https://vidrock.net/tv/1396/2/5",
      ],
    );
    assert.ok(episode.streams.every((s) => s.kind === "embed"));
    const missingImdb = await resolveAllStreams(providers, {
      tmdbId: 1396, imdbId: null, mediaType: "tv", title: "Breaking Bad",
      season: 1, episode: 1,
    }, false);
    assert.equal(missingImdb.streams.length, DEFAULT_PROVIDERS.filter((p) => !p.tvUrl?.includes("{imdbId}")).length);
    assert.equal(missingImdb.streams[0].url, "https://vidfast.vc/tv/1396/1/1");
    assert.equal(movie.streams.length, DEFAULT_PROVIDERS.length);
    assert.equal(episode.streams.length, DEFAULT_PROVIDERS.length);
    assert.equal(new Set(movie.streams.map((s) => s.url)).size, DEFAULT_PROVIDERS.length);
    assert.ok([...movie.streams, ...episode.streams, ...missingImdb.streams]
      .every((s) => isHttpUrl(s.url) && !/[{}]/.test(s.url)));
    assert.equal(episode.streams.find((s) => s.id === "builtin-upcloud-embed")?.url,
      "https://0123movie.space/pl/1396/2/5/");
    assert.equal(episode.streams.find((s) => s.id === "builtin-vidmoly-embed")?.url,
      "https://0123movie.space/vms/1396/2/5/");
    assert.equal(episode.streams.find((s) => s.id === "builtin-2embed-embed")?.url,
      "https://www.2embed.cc/embedtv/1396&s=2&e=5");
    assert.equal(episode.streams.find((s) => s.id === "builtin-cinesrc-embed")?.url,
      "https://cinesrc.st/embed/tv/1396?s=2&e=5");
    assert.equal(episode.streams.find((s) => s.id === "builtin-vidcore-embed")?.url,
      "https://vidcore.net/tv/1396/2/5?autoPlay=true");
    providers.forEach((p) => { p.enabled = false; });
    assert.equal((await resolveAllStreams(providers, {
      tmdbId: 550, imdbId: "tt0137523", mediaType: "movie", title: "Fight Club",
    }, false)).streams.length, 0);
  });
});

describe("providers", () => {
  it("validates only http/https URLs", () => {
    assert.equal(isHttpUrl("https://example.com/stream.m3u8"), true);
    assert.equal(isHttpUrl("http://192.168.1.5:8096"), true);
    assert.equal(isHttpUrl("javascript:alert(1)"), false);
    assert.equal(isHttpUrl("file:///etc/passwd"), false);
  });

  it("detects HLS, MP4, and embed URLs", () => {
    assert.equal(detectStreamKind("https://cdn.example/video/master.m3u8?token=1"), "hls");
    assert.equal(detectStreamKind("https://cdn.example/movie.mp4"), "mp4");
    assert.equal(detectStreamKind("https://player.example/embed/movie/550"), "embed");
  });

  it("expands embed URL templates and rejects missing imdbId when required", () => {
    const movieUrl = expandEmbedTemplate(
      "https://player.example/{type}/{tmdbId}?s={season}&e={episode}",
      { tmdbId: 550, imdbId: "tt0137523", mediaType: "movie", title: "Fight Club" },
    );
    assert.equal(movieUrl, "https://player.example/movie/550?s=1&e=1");

    const needsImdb = expandEmbedTemplate("https://player.example/{imdbId}", {
      tmdbId: 550,
      imdbId: null,
      mediaType: "movie",
      title: "Fight Club",
    });
    assert.equal(needsImdb, null);

    const padded = expandEmbedTemplate(
      "https://player.example/tv/{tmdbId}/s{seasonPadded}e{episodePadded}",
      { tmdbId: 1396, imdbId: "tt0903747", mediaType: "tv", title: "Breaking Bad", season: 2, episode: 5 },
    );
    assert.equal(padded, "https://player.example/tv/1396/s02e05");
  });

  it("uses tvUrl when resolving TV episodes for embed-template providers", async () => {
    const streams = await resolveProviderStreams(
      {
        id: "srv-1",
        name: "Server 1",
        type: "embed-template",
        url: "https://player.example/movie/{tmdbId}",
        tvUrl: "https://player.example/tv/{tmdbId}/{season}/{episode}",
        enabled: true,
      },
      { tmdbId: 1396, imdbId: "tt0903747", mediaType: "tv", title: "Breaking Bad", season: 1, episode: 3 },
      false,
    );
    assert.equal(streams.length, 1);
    assert.equal(streams[0].url, "https://player.example/tv/1396/1/3");
  });

  it("parses Stremio stream responses including headers and subtitles", () => {
    const streams = parseStremioStreams(
      {
        streams: [
          {
            name: "EdgeCDN",
            title: "1080p HLS English",
            url: "https://cdn.example/master.m3u8",
            behaviorHints: { proxyHeaders: { request: { Referer: "https://ref.example" } } },
            subtitles: [{ lang: "en", url: "https://cdn.example/en.srt" }],
          },
          {
            name: "TorrentOnly",
            infoHash: "abcdef",
          },
        ],
      },
      "MyAddon",
    );

    assert.equal(streams.length, 1);
    assert.equal(streams[0].kind, "hls");
    assert.equal(streams[0].quality, "1080P");
    assert.equal(streams[0].headers?.Referer, "https://ref.example");
    assert.equal(streams[0].subtitles?.length, 1);
  });

  it("ranks healthiest and fastest streams first", async () => {
    const mk = (id: string, url: string) => ({
      id,
      label: id,
      provider: id,
      url,
      kind: "embed" as const,
    });
    const input = [
      mk("dead", "https://dead.example/1"),
      mk("slow-ok", "https://slow.example/2"),
      mk("challenged", "https://cf.example/3"),
      mk("fast-ok", "https://fast.example/4"),
    ];
    const probeResults: Record<string, { ok: boolean; status: number; latencyMs: number }> = {
      "https://dead.example/1": { ok: false, status: 404, latencyMs: 50 },
      "https://slow.example/2": { ok: true, status: 200, latencyMs: 400 },
      "https://cf.example/3": { ok: false, status: 403, latencyMs: 80 },
      "https://fast.example/4": { ok: true, status: 200, latencyMs: 120 },
    };
    const ranked = await rankStreamsByHealth(input, false, async (url) => probeResults[url]);
    assert.deepEqual(
      ranked.map((s) => s.id),
      ["fast-ok", "slow-ok", "challenged", "dead"],
    );
  });

  it("picks each movie's own healthy server first", async () => {
    const providers = DEFAULT_PROVIDERS.map((p) => ({ ...p }));
    const movies = [
      { tmdbId: 550, imdbId: "tt0137523", mediaType: "movie" as const, title: "Fight Club" },
      { tmdbId: 603, imdbId: "tt0133093", mediaType: "movie" as const, title: "The Matrix" },
      { tmdbId: 27205, imdbId: "tt1375666", mediaType: "movie" as const, title: "Inception" },
    ];

    const healthyUrlByMovie: Record<number, string> = {
      550: "https://vidlink.pro/movie/550",
      603: "https://vidsrc.cc/v2/embed/movie/603",
      27205: "https://www.2embed.cc/embed/27205",
    };

    const topServers: string[] = [];
    for (const movie of movies) {
      const { streams } = await resolveAllStreams(providers, movie, false);
      const ranked = await rankStreamsByHealth(streams, false, async (url) =>
        url === healthyUrlByMovie[movie.tmdbId]
          ? { ok: true, status: 200, latencyMs: 90 }
          : { ok: false, status: 503, latencyMs: 300 },
      );
      topServers.push(ranked[0].url);
    }

    assert.deepEqual(topServers, [
      "https://vidlink.pro/movie/550",
      "https://vidsrc.cc/v2/embed/movie/603",
      "https://www.2embed.cc/embed/27205",
    ]);
  });

  it("prefers verified title+player servers over fast empty CSR shells and demotes dead/parked servers", async () => {
    const mk = (id: string, url: string) => ({
      id,
      label: id,
      provider: id,
      url,
      kind: "embed" as const,
    });
    const input = [
      mk("parked", "https://parked.example/550"),
      mk("fast-shell", "https://shell.example/550"),
      mk("player-only", "https://player.example/550"),
      mk("challenged", "https://cf.example/550"),
      mk("verified-slow", "https://verified-slow.example/550"),
      mk("verified-fast", "https://verified-fast.example/550"),
    ];
    const probeResults: Record<
      string,
      { ok: boolean; status: number; latencyMs: number; verified?: boolean; hasPlayer?: boolean; challenged?: boolean }
    > = {
      "https://parked.example/550": { ok: false, status: 200, latencyMs: 50 },
      "https://shell.example/550": { ok: true, status: 200, latencyMs: 250, hasPlayer: false, verified: false },
      "https://player.example/550": { ok: true, status: 200, latencyMs: 400, hasPlayer: true, verified: false },
      "https://cf.example/550": { ok: false, status: 200, latencyMs: 100, challenged: true },
      "https://verified-slow.example/550": { ok: true, status: 200, latencyMs: 900, hasPlayer: true, verified: true },
      "https://verified-fast.example/550": { ok: true, status: 200, latencyMs: 650, hasPlayer: true, verified: true },
    };

    const ranked = await rankStreamsByHealth(input, true, async (url) => probeResults[url], "Fight Club");
    assert.deepEqual(
      ranked.map((s) => s.id),
      ["verified-fast", "verified-slow", "player-only", "fast-shell", "challenged", "parked"],
    );
  });

  it("prioritizes the configured default server first and falls back when absent", () => {
    const streams = [
      { id: "builtin-vidfast-embed", label: "VidFast", provider: "VidFast", providerId: "builtin-vidfast", url: "https://a.example", kind: "embed" as const },
      { id: "builtin-videasy-embed", label: "Videasy", provider: "Videasy", providerId: "builtin-videasy", url: "https://b.example", kind: "embed" as const },
      { id: "builtin-vidlink-embed", label: "VidLink", provider: "VidLink", providerId: "builtin-vidlink", url: "https://c.example", kind: "embed" as const },
    ];
    assert.deepEqual(
      prioritizeDefaultServer(streams, "builtin-videasy").map((s) => s.providerId),
      ["builtin-videasy", "builtin-vidfast", "builtin-vidlink"],
    );
    assert.deepEqual(
      prioritizeDefaultServer(streams, "missing-server").map((s) => s.providerId),
      ["builtin-vidfast", "builtin-videasy", "builtin-vidlink"],
    );
  });

  it("accepts playback failures but ignores progress, nonfatal events and unrelated errors", () => {
    assert.ok(isEmbedFailure({ type: "EMBED_PLAYBACK_FAILED" }));
    assert.ok(isEmbedFailure({ type: "STREAM_UNAVAILABLE" }));
    assert.ok(isEmbedFailure(JSON.stringify({ type: "PLAYER_EVENT", data: { event: "error" } })));
    for (const payload of [
      { type: "PLAYER_EVENT", data: { event: "error", fatal: false } },
      { type: "PLAYER_EVENT", data: { event: "timeupdate" } },
      { type: "error" }, { type: "EMBED_PLAYING" }, null, "{bad", "error",
    ]) assert.equal(isEmbedFailure(payload), false);
  });

  it("parses valid embed postMessage progress payloads and rejects invalid ones", () => {
    assert.deepEqual(
      parseEmbedProgress({ type: "PLAYER_EVENT", data: { event: "timeupdate", currentTime: 90, duration: 3600 } }),
      { position: 90, duration: 3600 },
    );
    assert.deepEqual(
      parseEmbedProgress({ type: "MEDIA_DATA", data: { progress: { watched: 45, duration: 1200 } } }),
      { position: 45, duration: 1200 },
    );
    assert.deepEqual(
      parseEmbedProgress(JSON.stringify({ timestamp: 30, duration: 600 })),
      { position: 30, duration: 600 },
    );
    for (const bad of [null, "not json", "{bad", { currentTime: -1, duration: 10 }, { currentTime: 50, duration: 10 }, { currentTime: 5, duration: 0 }]) {
      assert.equal(parseEmbedProgress(bad), null);
    }
  });

  it("jumps to the next healthiest untried server on failure until exhausted", () => {
    const mk = (id: string, healthTier: number) => ({
      id,
      label: id,
      provider: id,
      url: `https://${id}.example/movie/550`,
      kind: "embed" as const,
      healthTier,
    });
    // Default server is first even though it is unhealthy (tier 4), followed by ranked alternatives.
    const sources = [mk("main-dead", 4), mk("backup-slow", 2), mk("backup-best", 0), mk("other-dead", 4)];
    const failed = new Set(["main-dead"]);

    const firstJump = pickNextHealthySource(sources, failed);
    assert.equal(firstJump?.id, "backup-best");

    failed.add("backup-best");
    const secondJump = pickNextHealthySource(sources, failed);
    assert.equal(secondJump?.id, "backup-slow");

    failed.add("backup-slow");
    const lastResort = pickNextHealthySource(sources, failed);
    assert.equal(lastResort?.id, "other-dead");

    failed.add("other-dead");
    assert.equal(pickNextHealthySource(sources, failed), null);
  });
});
