import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  downloadEstimate,
  formatDuration,
  formatVariantLabel,
  nextSpeedSample,
  pickPreferredVariant,
  resolveProbe,
} from "./download-stats.ts";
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

    // Prefers a single-variant master playlist with separate audio over a newer child media playlist.
    const singleMaster = await resolveProbe(
      [
        { url: "https://cdn.example/video-only.m3u8", kind: "hls" as const },
        { url: "https://cdn.example/master.m3u8", kind: "hls" as const },
      ],
      async (stream) =>
        stream.url.includes("master")
          ? { master: true, variants: [{ audio: "https://cdn.example/audio.m3u8" }] }
          : { master: false, variants: [{ audio: null }] },
    );
    assert.equal(singleMaster.stream.url, "https://cdn.example/master.m3u8");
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

  it("persists and validates defaultPlaybackQuality in settings", () => {
    const store = memoryStorage();
    assert.equal(loadSettings(store).defaultPlaybackQuality, "auto");
    saveSettings({ ...loadSettings(store), defaultPlaybackQuality: "720" }, store);
    assert.equal(loadSettings(store).defaultPlaybackQuality, "720");
    store.setItem("moviebai.settings.v1", JSON.stringify({ defaultPlaybackQuality: "best" }));
    assert.equal(loadSettings(store).defaultPlaybackQuality, "auto");
  });
});
