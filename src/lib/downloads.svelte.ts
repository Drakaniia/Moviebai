import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { MediaType } from "$lib/types";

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
}

export interface DownloadEntry extends DownloadItem {
  kind: "hls" | "file";
  url: string;
  audio: string | null;
  quality: string | null;
  headers: Record<string, string>;
  subtitles: string[];
  status: DownloadState;
  done: number;
  total: number;
  bytes: number;
  file: string | null;
  subtitleFiles: string[];
  error: string | null;
  added: number;
}

export interface MediaStream {
  url: string;
  headers: Record<string, string>;
}

export interface Variant {
  url: string;
  audio: string | null;
  label: string;
  bandwidth: number;
  height: number;
}

interface Probe {
  kind: "hls" | "file";
  variants: Variant[];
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
}

interface CapturedMedia {
  url: string;
  kind: "hls" | "file" | "subtitle";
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

export function downloadSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
}

export function downloadPercent({ done, total }: Pick<DownloadEntry, "done" | "total">): number | undefined {
  return total ? Math.min(100, Math.floor((done / total) * 100)) : undefined;
}

class DownloadStore {
  entries = $state<Record<string, DownloadEntry>>({});
  folder = $state<FolderInfo | null>(null);
  loading = $state(true);
  error = $state("");

  /** Media the player WebView loaded since the current source opened, newest last. */
  captured = $state<CapturedMedia[]>([]);

  private loadTask?: Promise<void>;
  private converting = new Set<string>();

  /** Best stream to save: the newest HLS playlist, else the newest direct file. */
  get capturedStream(): MediaStream | undefined {
    const pick = (kind: CapturedMedia["kind"]) => this.captured.findLast((media) => media.kind === kind);
    const media = pick("hls") ?? pick("file");
    return media && { url: media.url, headers: media.headers };
  }

  get capturedSubtitles(): string[] {
    return this.captured.filter((media) => media.kind === "subtitle").map((media) => media.url);
  }

  resetCapture() {
    this.captured = [];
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
        if (entry) Object.assign(entry, payload);
      });
      await listen<CapturedMedia>("media-captured", ({ payload }) => this.capture(payload));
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
    this.entries[entry.key] = entry;
    // Android has no ffmpeg: the native side remuxes finished .ts files to .mp4.
    const bridge = (window as DownloadWindow).MoviebaiAndroid;
    if (entry.status === "converting" && entry.file?.endsWith(".ts") && bridge?.remuxToMp4 && !this.converting.has(entry.key)) {
      this.converting.add(entry.key);
      bridge.remuxToMp4(entry.key, entry.file);
    }
  }

  get list(): DownloadEntry[] {
    return Object.values(this.entries).sort((a, b) => b.added - a.added || a.title.localeCompare(b.title));
  }

  probe(stream: MediaStream) {
    return invoke<Probe>("probe_stream", { url: stream.url, headers: stream.headers });
  }

  async start(item: DownloadItem, stream: MediaStream, probe: Probe, variant: Variant, subtitles: string[]) {
    await this.load();
    const entry = await invoke<DownloadEntry>("start_download", {
      request: {
        ...item,
        kind: probe.kind,
        url: variant.url,
        audio: variant.audio,
        quality: variant.label,
        headers: stream.headers,
        subtitles,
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
    return invoke<{ video: string; subtitles: string[] }>("offline_media", { key });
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
