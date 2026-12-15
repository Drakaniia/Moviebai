import { syncAdblockState } from "./proxy.ts";
import {
  effectiveTmdbKey,
  loadSettings,
  loadWatchProgress,
  loadWatchlist,
  removeWatchProgress,
  saveSettings,
  toggleWatchlistItem,
  upsertWatchProgress,
} from "./storage.ts";
import { isAndroidTv } from "./tv.ts";
import type { AppSettings, MediaItem, MediaType, WatchProgress } from "./types.ts";

class AppStore {
  settings = $state<AppSettings>(loadSettings());
  watchlist = $state<MediaItem[]>(loadWatchlist());
  progress = $state<WatchProgress[]>(loadWatchProgress());

  constructor() {
    syncAdblockState(this.settings.adblockEnabled);
  }

  get apiKey(): string {
    return effectiveTmdbKey(this.settings);
  }

  /** TV (10-foot, D-pad) UI: forced on Android TV, opt-in elsewhere. */
  get tvMode(): boolean {
    return isAndroidTv() || Boolean(this.settings.tvMode);
  }

  updateSettings(next: AppSettings): void {
    this.settings = next;
    saveSettings(next);
    syncAdblockState(next.adblockEnabled);
  }

  isInWatchlist(id: number, mediaType: MediaType): boolean {
    return this.watchlist.some((x) => x.id === id && x.mediaType === mediaType);
  }

  toggleWatchlist(item: MediaItem): void {
    this.watchlist = toggleWatchlistItem(item);
  }

  saveProgress(entry: WatchProgress): void {
    this.progress = upsertWatchProgress(entry);
  }

  removeProgress(id: number, mediaType: MediaType): void {
    this.progress = removeWatchProgress(id, mediaType);
  }

  getProgress(id: number, mediaType: MediaType): WatchProgress | undefined {
    return this.progress.find((x) => x.id === id && x.mediaType === mediaType);
  }
}

export const appStore = new AppStore();
