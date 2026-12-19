import assert from "node:assert/strict";
import { describe, it } from "node:test";
import packageMetadata from "../../package.json" with { type: "json" };
import { filterHlsPlaylist, isAdHost, isAdUrl } from "./adblock.ts";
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
import { compareSemver, getAppVersion } from "./updater.ts";
import { cleanName, isMsg, nameHue } from "./watch-party-msg.ts";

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

describe("mobile fullscreen detection", () => {
  it("identifies mobile phones without triggering on desktop viewports", () => {
    assert.equal(isMobilePhoneDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8)", true, 412), true);
    assert.equal(isMobilePhoneDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", true, 390), true);
    assert.equal(isMobilePhoneDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", false, 1080), false);
    assert.equal(isMobilePhoneDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", true, 800), false);
  });
});

describe("storage", () => {
  it("shows the server picker by default and respects a saved opt-out", () => {
    const store = memoryStorage();
    const settings = loadSettings(store);
    assert.equal(settings.showServerPicker, true);
    saveSettings({ ...settings, showServerPicker: false }, store);
    assert.equal(loadSettings(store).showServerPicker, false);
  });

  it("persists settings, watchlist toggles, and watch progress", () => {
    const store = memoryStorage();
    saveSettings({ tmdbApiKey: "abc", useRustProxy: true, adblockEnabled: true, showServerPicker: false, defaultServerId: "builtin-vidlink", providers: [] }, store);
    assert.equal(loadSettings(store).tmdbApiKey, "abc");
    assert.equal(loadSettings(store).defaultServerId, "builtin-vidlink");
    assert.equal(loadSettings(store).autoplayTrailers, true);
    saveSettings({ ...loadSettings(store), autoplayTrailers: false }, store);
    assert.equal(loadSettings(store).autoplayTrailers, false);
    // 0.8.0 stored "" for off/unset: now English; an explicit "off" sticks.
    saveSettings({ ...loadSettings(store), subtitleLanguage: "" }, store);
    assert.equal(loadSettings(store).subtitleLanguage, "eng");
    saveSettings({ ...loadSettings(store), subtitleLanguage: "off" }, store);
    assert.equal(loadSettings(store).subtitleLanguage, "off");
    assert.equal(loadSettings(store).showSubtitleControls, true);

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

  it("formats continue watching labels cleanly for embeds and timed streams", () => {
    const base = { id: 1, title: "X", posterPath: null, backdropPath: null, updatedAt: 1 };
    assert.equal(formatProgressSubtitle({ ...base, mediaType: "movie", position: 0, duration: 0 }), "Resume");
    assert.equal(formatProgressSubtitle({ ...base, mediaType: "movie", position: 125, duration: 600 }), "2m watched");
    assert.equal(formatProgressSubtitle({ ...base, mediaType: "tv", season: 2, episode: 4, position: 0, duration: 0 }), "S2 · E4");
    assert.equal(formatProgressSubtitle({ ...base, mediaType: "tv", season: 2, episode: 4, position: 190, duration: 2400 }), "S2 · E4 · 3m");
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

describe("updater", () => {
  it("compares v-prefixed and plain semver versions", () => {
    assert.equal(compareSemver("v0.2.0", "0.1.0"), 1);
    assert.equal(compareSemver("0.1.10", "0.1.2"), 1);
    assert.equal(compareSemver("v0.1.0", "0.1.0"), 0);
    assert.equal(compareSemver("0.1.0", "0.2.0"), -1);
  });

  it("uses the package version outside Tauri", async () => {
    assert.equal(await getAppVersion(), packageMetadata.version);
  });
});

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
