import { Channel, invoke } from "@tauri-apps/api/core";
import type { StreamSource } from "$lib/types";

export interface DownloadMovie {
  id: number;
  title: string;
}

export interface SavedMovie extends DownloadMovie {
  bytes: number;
}

interface DownloadProgress {
  received: number;
  total: number | null;
}

interface DownloadJob extends DownloadMovie {
  progress: DownloadProgress | null;
  canceling: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function downloadSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
}

export function percentDownloaded({ received, total }: DownloadProgress): number | undefined {
  return total ? Math.min(100, Math.floor((received / total) * 100)) : undefined;
}

class DownloadStore {
  movies = $state<SavedMovie[]>([]);
  active = $state<Record<number, DownloadJob>>({});
  errors = $state<Record<number, DownloadMovie & { message: string }>>({});
  loading = $state(true);
  error = $state("");

  private loadTask?: Promise<void>;

  load() {
    if (this.loadTask) return this.loadTask;
    this.loading = true;
    this.error = "";
    this.loadTask = invoke<SavedMovie[]>("list_downloads")
      .then((movies) => { this.movies = movies; })
      .catch((error) => {
        this.error = errorMessage(error);
        this.loadTask = undefined;
      })
      .then(() => { this.loading = false; });
    return this.loadTask;
  }

  async save(movie: DownloadMovie, source: StreamSource) {
    if (source.kind !== "mp4" || this.active[movie.id]) return;
    const { id, title } = movie;
    this.active[id] = { id, title, progress: null, canceling: false };
    const job = this.active[id];
    delete this.errors[id];
    try {
      await this.load();
      if (this.movies.some((saved) => saved.id === id)) return;
      const onProgress = new Channel<DownloadProgress>((progress) => { job.progress = progress; });
      const saved = await invoke<SavedMovie>("download_movie", {
        id,
        title,
        url: source.url,
        headers: source.headers ? { ...source.headers } : undefined,
        onProgress,
      });
      this.movies = [...this.movies, saved].sort((a, b) => a.title.localeCompare(b.title));
      delete this.errors[id];
    } catch (error) {
      this.errors[id] = { id, title, message: errorMessage(error) };
    } finally {
      delete this.active[id];
    }
  }

  async cancel(id: number) {
    const job = this.active[id];
    if (!job?.progress || job.canceling) return;
    job.canceling = true;
    try {
      await invoke("cancel_download", { id });
    } catch (error) {
      this.errors[id] = { id, title: job.title, message: errorMessage(error) };
      job.canceling = false;
    }
  }

  async remove(id: number) {
    await invoke("remove_download", { id });
    this.movies = this.movies.filter((movie) => movie.id !== id);
  }

  playbackUrl(id: number) {
    return invoke<string>("offline_movie_url", { id });
  }
}

export const downloads = new DownloadStore();
