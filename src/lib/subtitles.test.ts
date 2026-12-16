import assert from "node:assert/strict";
import { test } from "node:test";
import { EmbedClock } from "./embed-clock.ts";
import { cuesAt, onlineSubtitlesUrl, parseVttCues, rankOnlineSubtitles, srtToVtt } from "./subtitles.ts";

test("onlineSubtitlesUrl builds movie and episode addon URLs", () => {
  assert.equal(
    onlineSubtitlesUrl({ imdbId: "tt0111161", mediaType: "movie" }),
    "https://opensubtitles-v3.strem.io/subtitles/movie/tt0111161.json",
  );
  assert.equal(
    onlineSubtitlesUrl({ imdbId: "tt0903747", mediaType: "tv", season: 1, episode: 2 }),
    "https://opensubtitles-v3.strem.io/subtitles/series/tt0903747:1:2.json",
  );
  assert.equal(onlineSubtitlesUrl({ imdbId: "tt0903747", mediaType: "tv" }), null);
  assert.equal(onlineSubtitlesUrl({ imdbId: "../x", mediaType: "movie" }), null);
});

test("rankOnlineSubtitles puts the preferred language first and caps the rest", () => {
  const sub = (lang: string, id: number) => ({ lang, url: `https://subs5.strem.io/file/${id}` });
  const raw = {
    subtitles: [
      sub("eng", 1), sub("eng", 2), sub("eng", 3),
      sub("spa", 4), sub("spa", 5), sub("spa", 6), sub("spa", 7),
      sub("xyz", 8),
      { lang: "eng", url: "http://insecure.test/x" },
      { lang: "eng" },
    ],
  };
  const tracks = rankOnlineSubtitles(raw, "spa");
  assert.deepEqual(tracks.map((t) => t.label), ["Spanish 1", "Spanish 2", "Spanish 3", "Spanish 4", "English 1", "English 2", "XYZ"]);
  assert.ok(tracks.every((t) => t.online && t.url.startsWith("https://")));
  assert.deepEqual(rankOnlineSubtitles({ nope: 1 }, "eng"), []);
});

test("parseVttCues strips tags and finds the active cue", () => {
  const vtt = srtToVtt("1\n00:00:01,000 --> 00:00:02,500\n<i>Hello</i> &amp; bye\n\n2\n01:00:00,000 --> 01:00:01,000\n{\\an8}Top");
  const cues = parseVttCues(vtt);
  assert.deepEqual(cues, [
    { start: 1, end: 2.5, text: "Hello & bye" },
    { start: 3600, end: 3601, text: "Top" },
  ]);
  assert.deepEqual(cuesAt(cues, 2).map((c) => c.text), ["Hello & bye"]);
  assert.deepEqual(cuesAt(cues, 2.5), []);
});

test("EmbedClock extrapolates between embed reports and stops on pause", () => {
  const clock = new EmbedClock();
  clock.observe(100, 0);
  assert.equal(clock.now(1000), 100); // first report: playing state unknown yet
  clock.observe(101, 1000);
  assert.equal(clock.now(1500), 101.5);
  assert.ok(clock.now(60_000) < 105, "stale reports must not run away");
  clock.observe(101, 3000); // same position after 2s: paused
  assert.equal(clock.now(4000), 101);
  clock.nudge(-0.5);
  assert.equal(clock.snapshot(4000).time, 100.5);
});

test("EmbedClock runs as a manual clock for silent embeds", () => {
  const clock = new EmbedClock();
  clock.toggleManual(0);
  assert.equal(clock.now(10_000), 10);
  clock.toggleManual(10_000);
  assert.equal(clock.now(20_000), 10);
  assert.equal(clock.snapshot(20_000).synced, false);
});
