import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { downloadPercent as percentOf, nextSpeedSample, resolveProbe, type SpeedSample } from "#lib/download-stats";
import type { MediaType } from "#lib/types";

export type DownloadState = "queued" | "downloading" | "converting" | "paused" | "failed" | "complete";

/** What the player knows about the title being downloaded. */
export interface DownloadItem {
  key: string;
  title: string;
  fileName: string;
  mediaType: MediaType;
  tmdbId: number;
  season?: number;
  episode?: number;
  durationSeconds?: number;
}

export interface DownloadSubtitle {
  url: string;
  lang?: string;
  label?: string;
  default?: boolean;
}

export interface OfflineSubtitle {
  url: string;
  lang: string;
  label: string;
  default: boolean;
}

export interface DownloadEntry extends DownloadItem {
  kind: "hls" | "dash" | "file";
  url: string;
  audio: string | null;
  quality: string | null;
  headers: Record<string, string>;
  subtitles: Array<string | DownloadSubtitle>;
  status: DownloadState;
  done: number;
  total: number;
  bytes: number;
  file: string | null;
  subtitleFiles: string[];
  embeddedSubtitles?: boolean;
  error: string | null;
  added: number;
}

export interface MediaStream {
  url: string;
  headers: Record<string, string>;
  kind?: "hls" | "dash" | "file";
}

export interface Variant {
  url: string;
  audio: string | null;
  subtitles?: DownloadSubtitle[];
  label: string;
  bandwidth: number;
  height: number;
}

interface Probe {
  kind: "hls" | "dash" | "file";
  variants: Variant[];
  master?: boolean;
}

interface FolderInfo {
  path: string;
  custom: boolean;
}

interface ProgressEvent {
  key: string;
  done: number;
  total: number;
  bytes: number;
}

interface AndroidDownloadBridge {
  remuxToMp4?: (key: string, input: string) => void;
  /** Keeps the app alive with a progress notification while count > 0; percent is -1 when unknown. */
  downloadsActive?: (count: number, title: string, percent: number) => void;
}

interface CapturedMedia {
  url: string;
  kind: "hls" | "dash" | "file" | "subtitle";
  headers: Record<string, string>;
}

type DownloadWindow = Window & {
  MoviebaiAndroid?: AndroidDownloadBridge;
  __moviebaiRemuxed?: (result: { key: string; error: string | null }) => void;
  __moviebaiCaptured?: (media: CapturedMedia) => void;
};

const MAX_CAPTURED = 20;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export { downloadPercent, downloadSize } from "#lib/download-stats";

class DownloadStore {
  entries = $state<Record<string, DownloadEntry>>({});
  folder = $state<FolderInfo | null>(null);
  loading = $state(true);
  error = $state("");

  /** Media the player WebView loaded since the current source opened, newest last. */
  captured = $state<CapturedMedia[]>([]);
  /** True once the player streamed video since the current source opened, captured or not. */
  playbackSeen = $state(false);
  /** Smoothed bytes per second for each running download. */
  speeds = $state<Record<string, number>>({});

  private samples = new Map<string, SpeedSample>();
  private loadTask?: Promise<void>;
  private converting = new Set<string>();

  /** Captured streams in probe order: newest HLS playlists, then DASH manifests, then direct files. */
  get capturedStreams(): MediaStream[] {
    const pick = (kind: "hls" | "dash" | "file") =>
      this.captured
        .filter((media) => media.kind === kind)
        .reverse()
        .map(({ url, headers }) => ({ url, headers, kind }));
    return [...pick("hls"), ...pick("dash"), ...pick("file")];
  }

  /** Best stream to save: the newest HLS playlist, else the newest direct file. */
  get capturedStream(): MediaStream | undefined {
    return this.capturedStreams[0];
  }

  get capturedSubtitles(): string[] {
    return this.captured.filter((media) => media.kind === "subtitle").map((media) => media.url);
  }

  resetCapture() {
    // Must not read this.captured here: callers run inside an $effect, and a read would make it loop.
    this.captured = [];
    this.playbackSeen = false;
  }

  private capture(media: CapturedMedia) {
    if (this.captured.some((known) => known.url === media.url)) return;
    this.captured = [...this.captured, media].slice(-MAX_CAPTURED);
  }

  load() {
    if (this.loadTask) return this.loadTask;
    this.loading = true;
    this.error = "";
    this.loadTask = (async () => {
      await listen<DownloadEntry>("download-updated", ({ payload }) => this.apply(payload));
      await listen<ProgressEvent>("download-progress", ({ payload }) => {
        const entry = this.entries[payload.key];
        if (!entry) return;
        Object.assign(entry, payload);
        const sample = nextSpeedSample(this.samples.get(payload.key), payload.bytes, performance.now());
        this.samples.set(payload.key, sample);
        if (sample.speed !== undefined) this.speeds[payload.key] = sample.speed;
        this.notifyAndroid();
      });
      await listen<CapturedMedia>("media-captured", ({ payload }) => this.capture(payload));
      await listen("media-playing", () => { if (!this.playbackSeen) this.playbackSeen = true; });
      (window as DownloadWindow).__moviebaiCaptured = (media) => this.capture(media);
      (window as DownloadWindow).__moviebaiRemuxed = ({ key, error }) => {
        this.converting.delete(key);
        invoke("finish_conversion", { key, error }).catch((err) => { this.error = errorMessage(err); });
      };
      const [list, folder] = await Promise.all([
        invoke<DownloadEntry[]>("list_downloads"),
        invoke<FolderInfo>("download_folder"),
      ]);
      this.folder = folder;
      for (const entry of list) this.apply(entry);
    })()
      .catch((error) => {
        this.error = errorMessage(error);
        this.loadTask = undefined;
      })
      .then(() => { this.loading = false; });
    return this.loadTask;
  }

  private apply(entry: DownloadEntry) {
    if (this.entries[entry.key]?.status !== entry.status) {
      // A new phase (resume, pause, finish) starts a fresh speed reading.
      this.samples.delete(entry.key);
      delete this.speeds[entry.key];
    }
    this.entries[entry.key] = entry;
    this.notifyAndroid();
    // Android has no ffmpeg: the native side remuxes finished .ts files (or video + separate audio) to .mp4.
    const bridge = (window as DownloadWindow).MoviebaiAndroid;
    const needsRemux = entry.file && (entry.file.endsWith(".ts") || (entry.file.endsWith(".mp4") && Boolean(entry.audio)));
    if (entry.status === "converting" && needsRemux && bridge?.remuxToMp4 && !this.converting.has(entry.key)) {
      this.converting.add(entry.key);
      bridge.remuxToMp4(entry.key, entry.file!);
    }
  }

  /** Downloads that are queued, running or converting. */
  get running(): DownloadEntry[] {
    return this.list.filter((entry) => entry.status === "queued" || entry.status === "downloading" || entry.status === "converting");
  }

  private notifyAndroid() {
    const bridge = (window as DownloadWindow).MoviebaiAndroid;
    if (!bridge?.downloadsActive) return;
    const running = this.running;
    const current = running.find((entry) => entry.status === "downloading") ?? running[0];
    bridge.downloadsActive(running.length, current?.title ?? "", (current && percentOf(current)) ?? -1);
  }

  get list(): DownloadEntry[] {
    return Object.values(this.entries).sort((a, b) => b.added - a.added || a.title.localeCompare(b.title));
  }

  probe(stream: MediaStream) {
    return invoke<Probe>("probe_stream", { url: stream.url, headers: stream.headers });
  }

  probeBest(candidates: MediaStream[]) {
    return resolveProbe(candidates, (stream) => this.probe(stream));
  }

  async start(
    item: DownloadItem,
    stream: MediaStream,
    probe: Probe,
    variant: Variant,
    subtitles: Array<string | DownloadSubtitle>,
  ) {
    await this.load();
    const { durationSeconds: _, ...requestItem } = item;
    const normalizedSubs: DownloadSubtitle[] = subtitles.map((sub) =>
      typeof sub === "string" ? { url: sub } : sub,
    );
    const entry = await invoke<DownloadEntry>("start_download", {
      request: {
        ...requestItem,
        kind: probe.kind,
        url: variant.url,
        audio: variant.audio,
        quality: variant.label,
        headers: stream.headers,
        subtitles: normalizedSubs,
      },
    });
    this.apply(entry);
  }

  pause(key: string) {
    return invoke("pause_download", { key });
  }

  resume(key: string) {
    return invoke("resume_download", { key });
  }

  async remove(key: string, deleteFile: boolean) {
    await invoke("remove_download", { key, deleteFile });
    delete this.entries[key];
  }

  playback(key: string) {
    return invoke<{ video: string; subtitles: string[]; subtitleTracks?: OfflineSubtitle[] }>("offline_media", { key });
  }

  async chooseFolder() {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ directory: true, defaultPath: this.folder?.path });
    if (typeof path === "string") this.folder = await invoke<FolderInfo>("set_download_folder", { path });
  }

  async resetFolder() {
    this.folder = await invoke<FolderInfo>("set_download_folder", { path: null });
  }
}

export const downloads = new DownloadStore();
