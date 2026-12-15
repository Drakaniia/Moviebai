import assert from "node:assert/strict";
import { describe, it } from "node:test";
import packageMetadata from "../../package.json" with { type: "json" };
import {
  detectStreamKind,
  expandEmbedTemplate,
  isHttpUrl,
  parseEmbedProgress,
  parseStremioStreams,
  prioritizeDefaultServer,
  rankStreamsByHealth,
  resolveProviderStreams,
  resolveAllStreams,
} from "./providers.ts";
import { isMobilePhoneDevice } from "./fullscreen.ts";
import {
  formatProgressSubtitle,
  loadSettings,
  loadWatchProgress,
  loadWatchlist,
  parseProvidersJson,
  saveSettings,
  toggleWatchlistItem,
  upsertWatchProgress,
  type StorageLike,
} from "./storage.ts";
import { srtToVtt } from "./subtitles.ts";
import {
  EXPLORE_CHANNELS,
  buildDiscoverParams,
  searchOrDiscover,
  fetchExploreChannels,
  genreNames,
  isBearerToken,
  mapCast,
  mapTmdbItem,
  monthDateRange,
  pickTrailerKey,
  qualityFromReleaseDates,
  tmdbImage,
  periodStart,
  tvQuality,
} from "./tmdb.ts";
import { DEFAULT_PROVIDERS } from "./default-providers.ts";
import { filterHlsPlaylist, isAdHost, isAdUrl } from "./adblock.ts";
import { compareSemver, getAppVersion } from "./updater.ts";
import {
  downloadEstimate,
  formatDuration,
  formatVariantLabel,
  nextSpeedSample,
  pickPreferredVariant,
  resolveProbe,
} from "./download-stats.ts";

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
    assert.ok(episode.streams.every((s) => s.kind === "embed"));
    const missingImdb = await resolveAllStreams(providers, {
      tmdbId: 1396, imdbId: null, mediaType: "tv", title: "Breaking Bad",
      season: 1, episode: 1,
    }, false);
    assert.equal(missingImdb.streams.length, DEFAULT_PROVIDERS.filter((p) => !p.tvUrl?.includes("{imdbId}")).length);
    assert.equal(missingImdb.streams[0].url, "https://vidfast.vc/tv/1396/1/1");
    assert.equal(movie.streams.length, 20);
    assert.equal(episode.streams.length, 20);
    assert.equal(new Set(movie.streams.map((s) => s.url)).size, 20);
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

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe("srtToVtt", () => {
  it("converts SRT timestamps and drops sequence numbers", () => {
    const srt = "\uFEFF1\r\n00:00:01,250 --> 00:00:04,500\r\nHello world\r\n\r\n2\r\n00:00:05,000 --> 00:00:07,100\r\nLine one\r\nLine two";
    const vtt = srtToVtt(srt);
    assert.ok(vtt.startsWith("WEBVTT\n\n"));
    assert.ok(vtt.includes("00:00:01.250 --> 00:00:04.500\nHello world"));
    assert.ok(vtt.includes("00:00:05.000 --> 00:00:07.100\nLine one\nLine two"));
    assert.ok(!vtt.includes("\n1\n"));
  });

  it("preserves already valid WEBVTT content", () => {
    const input = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi";
    assert.equal(srtToVtt(input), `${input}\n`);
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
});

describe("mobile fullscreen detection", () => {
  it("identifies mobile phones without triggering on desktop viewports", () => {
    assert.equal(isMobilePhoneDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8)", true, 412), true);
    assert.equal(isMobilePhoneDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", true, 390), true);
    assert.equal(isMobilePhoneDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", false, 1080), false);
    assert.equal(isMobilePhoneDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", true, 800), false);
  });
});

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

describe("storage", () => {
  it("persists settings, watchlist toggles, and watch progress", () => {
    const store = memoryStorage();
    saveSettings({ tmdbApiKey: "abc", useRustProxy: true, adblockEnabled: true, showServerPicker: false, defaultServerId: "builtin-vidlink", providers: [] }, store);
    assert.equal(loadSettings(store).tmdbApiKey, "abc");
    assert.equal(loadSettings(store).defaultServerId, "builtin-vidlink");

    const item = {
      id: 1,
      mediaType: "movie" as const,
      title: "Demo",
      overview: "",
      posterPath: null,
      backdropPath: null,
      releaseDate: "2024-01-01",
      voteAverage: 8,
      genreIds: [],
    };
    toggleWatchlistItem(item, store);
    assert.equal(loadWatchlist(store).length, 1);
    toggleWatchlistItem(item, store);
    assert.equal(loadWatchlist(store).length, 0);

    upsertWatchProgress(
      {
        id: 1,
        mediaType: "movie",
        title: "Demo",
        posterPath: null,
        backdropPath: null,
        position: 120,
        duration: 600,
        updatedAt: 1000,
      },
      store,
    );
    assert.equal(loadWatchProgress(store).length, 1);

    // Completing >95% of a movie clears it from Continue Watching
    upsertWatchProgress(
      {
        id: 1,
        mediaType: "movie",
        title: "Demo",
        posterPath: null,
        backdropPath: null,
        position: 580,
        duration: 600,
        updatedAt: 2000,
      },
      store,
    );
    assert.equal(loadWatchProgress(store).length, 0);
  });

  it("parses and merges VITE_DEFAULT_PROVIDERS with saved providers", () => {
    const defaults = parseProvidersJson(
      JSON.stringify([
        {
          name: "Server 1",
          type: "embed-template",
          url: "https://host1.example/movie/{tmdbId}",
          tvUrl: "https://host1.example/tv/{tmdbId}/{season}/{episode}",
        },
        {
          name: "Bad",
          url: "javascript:alert(1)",
        },
      ]),
    );
    assert.equal(defaults.length, 1);
    assert.equal(defaults[0].tvUrl, "https://host1.example/tv/{tmdbId}/{season}/{episode}");

    const store = memoryStorage();
    const loaded = loadSettings(store, defaults);
    assert.equal(loaded.providers.length, 1);
    assert.equal(loaded.providers[0].name, "Server 1");
  });
});

describe("adblock", () => {
  it("detects ad hosts and ad URLs without flagging video CDNs", () => {
    assert.equal(isAdHost("doubleclick.net"), true);
    assert.equal(isAdHost("pubads.g.doubleclick.net"), true);
    assert.equal(isAdHost("popads.net"), true);
    assert.equal(isAdHost("d1234.cloudfront.net"), false);

    assert.equal(isAdUrl("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"), true);
    assert.equal(isAdUrl("https://cdn.example.com/preroll/ad1.ts"), true);
    assert.equal(isAdUrl("https://player.example.com/vast?id=42"), true);
    assert.equal(isAdUrl("https://cdn.exosrv.com/popunder.js"), true);
    assert.equal(isAdUrl("https://createlouisville.org/14/ca0843f2a5e7d293c826930890ccf5f5"), true);
    assert.equal(isAdUrl("https://tagivi.com/1/f26b4660b362dbe0d52e7283b814ea87"), true);
    assert.equal(isAdUrl("https://unknown-rotator.example/14/0123456789abcdef0123456789abcdef"), true);
    assert.equal(isAdUrl("https://unknown-rotator.example/ab/cd/ef/0123456789abcdef0123456789abcdef.js"), true);
    assert.equal(isAdUrl("https://unknown-rotator.example/0123456789abcdef0123456789abcdef/invoke.js"), true);
    assert.equal(isAdUrl("https://unknown-rotator.example/sbar.json?key=abc"), true);
    assert.equal(isAdUrl("https://unknown-rotator.example/pixel/sbe?t=1"), true);
    assert.equal(isAdUrl("https://a.cineflix.st/js/pa-YfhvAp4Y0BV8sK6K2mYZX.js"), true);
    assert.equal(isAdUrl("https://vidfast.vc/movie/550"), false);
    assert.equal(isAdUrl("https://vidlink.pro/script.js"), false);
    assert.equal(isAdUrl("https://api.themoviedb.org/3/movie/550"), false);
    assert.equal(isAdUrl("https://cdn.example.com/hls/movie/seg-001.ts"), false);
    assert.equal(isAdUrl("blob:https://moviebai.app/1234"), false);
  });

  it("strips CUE-OUT, CUE-OUT-CONT, DATERANGE interstitials, and ad MAP/segment URIs from HLS playlists", () => {
    const playlist = [
      "#EXTM3U",
      "#EXT-X-TARGETDURATION:6",
      "#EXT-X-CUE-OUT-CONT:ElapsedTime=5.0,Duration=15",
      "#EXTINF:5.0,",
      "midbreak-ad.ts",
      "#EXT-X-CUE-IN",
      "#EXTINF:6.0,",
      "seg-1.ts",
      '#EXT-X-DATERANGE:ID="ad1",CLASS="com.apple.hls.interstitial",X-ASSET-URI="https://ad.example/v.m3u8"',
      "#EXT-X-SPLICEPOINT-SCTE35:0xFC30",
      "#EXT-X-CUE-OUT:DURATION=15",
      "#EXTINF:5.0,",
      "ad-1.ts",
      "#EXTINF:5.0,",
      "ad-2.ts",
      "#EXT-X-CUE-IN",
      "#EXT-X-DISCONTINUITY",
      '#EXT-X-MAP:URI="https://pubads.g.doubleclick.net/gampad/init.mp4"',
      "#EXTINF:6.0,",
      "https://pubads.g.doubleclick.net/gampad/ad-seg.ts",
      "#EXTINF:6.0,",
      "seg-2.ts",
      "#EXT-X-ENDLIST",
    ].join("\n");

    const res = filterHlsPlaylist(playlist, "https://cdn.example.com/hls/master.m3u8");
    assert.equal(res.blockedSegments, 5);
    assert.equal(res.manifest.includes("midbreak-ad.ts"), false);
    assert.equal(res.manifest.includes("ad-1.ts"), false);
    assert.equal(res.manifest.includes("doubleclick.net"), false);
    assert.equal(res.manifest.includes("X-ASSET-URI"), false);
    assert.equal(res.manifest.includes("SPLICEPOINT"), false);
    assert.equal(res.manifest.includes("seg-1.ts"), true);
    assert.equal(res.manifest.includes("seg-2.ts"), true);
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

describe("updater semver", () => {
  it("compares v-prefixed and plain semver versions", () => {
    assert.equal(compareSemver("v0.2.0", "0.1.0"), 1);
    assert.equal(compareSemver("0.1.10", "0.1.2"), 1);
    assert.equal(compareSemver("v0.1.0", "0.1.0"), 0);
    assert.equal(compareSemver("0.1.0", "0.2.0"), -1);
  });
});

import { cleanName, isMsg, nameHue } from "./watch-party-msg.ts";

describe("watch party isMsg", () => {
  it("accepts valid messages", () => {
    assert.ok(isMsg({ k: "play", t: 12.5 }));
    assert.ok(isMsg({ k: "sync", href: "/party?room=ABC234&type=tv&id=1", t: 0, playing: false }));
    assert.ok(isMsg({ k: "chat", text: "hi" }));
    // Duplicate member ids would crash the keyed member list on guests.
    assert.equal(isMsg({ k: "room", hostId: "h", locked: false, members: [{ id: "a", name: "A" }, { id: "a", name: "B" }] }), false);
    assert.ok(isMsg({ k: "room", hostId: "h", locked: false, members: [{ id: "a", name: "A" }, { id: "b", name: "B" }] }));
    assert.ok(isMsg({ k: "chat", text: "hi", name: "Ana" }));
    assert.ok(isMsg({ k: "hello", name: "Ana" }));
    assert.ok(isMsg({ k: "react", emoji: "🔥" }));
    assert.ok(isMsg({ k: "room", hostId: "h", locked: true, members: [{ id: "h", name: "Host" }] }));
    assert.ok(isMsg({ k: "history", lines: [{ name: "Ana", text: "yo" }] }));
    assert.ok(isMsg({ k: "kick" }));
  });
  it("rejects malformed or hostile messages", () => {
    for (const m of [null, "play", { k: "play" }, { k: "seek", t: NaN }, { k: "pause", t: -1 },
      { k: "eval", t: 1 }, { k: "sync", href: "https://x.io", t: 1, playing: true },
      { k: "sync", href: "//x.io", t: 1, playing: true }, { k: "sync", href: "/\\x.io", t: 1, playing: true },
      { k: "sync", href: "/a", t: 1 }, { k: "chat", text: "  " }, { k: "chat", text: 5 },
      { k: "chat", text: "x".repeat(301) }, { k: "sync", href: "/watch?id=1", t: 1, playing: true },
      { k: "chat", text: "hi", name: "x".repeat(25) }, { k: "hello", name: " " }, { k: "react", emoji: "<b>" },
      { k: "room", hostId: "h", locked: "no", members: [] }, { k: "room", hostId: "h", locked: false, members: [{ id: "h" }] },
      { k: "room", hostId: "h", locked: false, members: Array(65).fill({ id: "a", name: "a" }) },
      { k: "history", lines: [{ name: "a", text: "" }] }, { k: "history", lines: Array(51).fill({ name: "a", text: "b" }) }])
      assert.equal(isMsg(m), false, JSON.stringify(m));
  });
});

describe("watch party names", () => {
  it("cleans display names and gives stable avatar hues", () => {
    assert.equal(cleanName("  Ana \n  Lee  "), "Ana Lee");
    assert.equal(cleanName("   "), "");
    assert.equal(cleanName("x".repeat(40)).length, 24);
    assert.equal(nameHue("Ana"), nameHue("Ana"));
    assert.ok(nameHue("Ana") >= 0 && nameHue("Ana") < 360);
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

describe("resume helpers", () => {
  it("formats continue watching labels cleanly for embeds and timed streams", () => {
    const base = { id: 1, title: "X", posterPath: null, backdropPath: null, updatedAt: 1 };
    assert.equal(formatProgressSubtitle({ ...base, mediaType: "movie", position: 0, duration: 0 }), "Resume");
    assert.equal(formatProgressSubtitle({ ...base, mediaType: "movie", position: 125, duration: 600 }), "2m watched");
    assert.equal(formatProgressSubtitle({ ...base, mediaType: "tv", season: 2, episode: 4, position: 0, duration: 0 }), "S2 · E4");
    assert.equal(formatProgressSubtitle({ ...base, mediaType: "tv", season: 2, episode: 4, position: 190, duration: 2400 }), "S2 · E4 · 3m");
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

  it("uses the package version outside Tauri", async () => {
    assert.equal(await getAppVersion(), packageMetadata.version);
  });
});

describe("download stats", () => {
  it("smooths speed and ignores the first reading and resets", () => {
    const first = nextSpeedSample(undefined, 1_000_000, 0);
    assert.equal(first.speed, undefined);
    const second = nextSpeedSample(first, 3_000_000, 1000);
    assert.equal(second.speed, 2_000_000);
    const third = nextSpeedSample(second, 4_000_000, 2000);
    assert.equal(third.speed, 1_800_000);
    // A lower byte count (restart) keeps the old speed instead of going negative.
    assert.equal(nextSpeedSample(third, 10, 3000).speed, 1_800_000);
  });

  it("estimates size and time left for HLS segments and plain files", () => {
    assert.deepEqual(downloadEstimate({ done: 25, total: 100, bytes: 50_000_000 }, 1_000_000), {
      totalBytes: 200_000_000,
      secondsLeft: 150,
    });
    assert.deepEqual(downloadEstimate({ done: 400, total: 1000, bytes: 400 }, 100), { totalBytes: 1000, secondsLeft: 6 });
    assert.deepEqual(downloadEstimate({ done: 0, total: 0, bytes: 0 }, undefined), { totalBytes: undefined, secondsLeft: undefined });
  });

  it("formats durations", () => {
    assert.equal(formatDuration(42), "42s");
    assert.equal(formatDuration(125), "2m 5s");
    assert.equal(formatDuration(3720), "1h 2m");
  });

  it("formats variant labels with estimated size when duration is known", () => {
    const v1080 = { label: "1080p · 4.0 Mbps", height: 1080, bandwidth: 4_000_000 };
    assert.equal(formatVariantLabel(v1080, 3600), "1080p · ~1.7 GB");
    assert.equal(formatVariantLabel(v1080, 600), "1080p · ~286.1 MB");
    assert.equal(formatVariantLabel(v1080, undefined), "1080p · 4.0 Mbps");
    assert.equal(formatVariantLabel({ label: "Original", height: 0, bandwidth: 0 }, 3600), "Original");
    assert.equal(formatVariantLabel({ label: "2.0 Mbps", height: 0, bandwidth: 2_000_000 }, 600), "~143.1 MB");
  });

  it("picks preferred variant by quality cap and falls back safely", () => {
    const variants = [
      { label: "1080p", height: 1080, bandwidth: 5_000_000 },
      { label: "720p", height: 720, bandwidth: 2_500_000 },
      { label: "480p", height: 480, bandwidth: 1_000_000 },
    ];
    assert.equal(pickPreferredVariant(variants, "best").label, "1080p");
    assert.equal(pickPreferredVariant(variants, "ask").label, "1080p");
    assert.equal(pickPreferredVariant(variants, "720").label, "720p");
    assert.equal(pickPreferredVariant(variants, "480").label, "480p");
    assert.equal(pickPreferredVariant(variants.slice(0, 2), "480").label, "720p");
  });

  it("prefers multi-variant master playlist over newer single-variant child playlist", async () => {
    const probed: string[] = [];
    const res = await resolveProbe(
      [
        { url: "https://cdn.example/720p/index.m3u8", kind: "hls" as const },
        { url: "https://cdn.example/master.m3u8", kind: "hls" as const },
        { url: "https://cdn.example/video.mp4", kind: "file" as const },
      ],
      async (stream) => {
        probed.push(stream.url);
        return stream.url.includes("master")
          ? { variants: [{ label: "1080p" }, { label: "720p" }] }
          : { variants: [{ label: "Original" }] };
      },
    );
    assert.equal(res.stream.url, "https://cdn.example/master.m3u8");
    assert.equal(res.probe.variants.length, 2);
    assert.deepEqual(probed, ["https://cdn.example/720p/index.m3u8", "https://cdn.example/master.m3u8"]);

    // Stops before probing file candidates once an HLS fallback succeeded.
    const singleProbed: string[] = [];
    const single = await resolveProbe(
      [
        { url: "https://cdn.example/only.m3u8", kind: "hls" as const },
        { url: "https://cdn.example/trailer.mp4", kind: "file" as const },
      ],
      async (stream) => {
        singleProbed.push(stream.url);
        return { variants: [{ label: "Original" }] };
      },
    );
    assert.equal(single.stream.url, "https://cdn.example/only.m3u8");
    assert.deepEqual(singleProbed, ["https://cdn.example/only.m3u8"]);
  });

  it("persists and validates defaultDownloadQuality in settings", () => {
    const store = memoryStorage();
    assert.equal(loadSettings(store).defaultDownloadQuality, "ask");
    const settings = loadSettings(store);
    saveSettings({ ...settings, defaultDownloadQuality: "720" }, store);
    assert.equal(loadSettings(store).defaultDownloadQuality, "720");
    store.setItem("moviebai.settings.v1", JSON.stringify({ defaultDownloadQuality: "999p" }));
    assert.equal(loadSettings(store).defaultDownloadQuality, "ask");
  });
});
