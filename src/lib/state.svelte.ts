import { syncAdblockState } from "./proxy.ts";
import {
  effectiveTmdbKey,
  loadReminders,
  loadSettings,
  loadWatchProgress,
  loadWatchlist,
  removeReminderItem,
  removeWatchProgress,
  saveSettings,
  toggleReminderItem,
  toggleWatchlistItem,
  upsertWatchProgress,
} from "./storage.ts";
import { isAndroidTv } from "./tv.ts";
import { normalizeRegion } from "./upcoming.ts";
import type { AppSettings, MediaItem, MediaType, UpcomingReminder, WatchProgress } from "./types.ts";

class AppStore {
  settings = $state<AppSettings>(loadSettings());
  watchlist = $state<MediaItem[]>(loadWatchlist());
  progress = $state<WatchProgress[]>(loadWatchProgress());
  reminders = $state<UpcomingReminder[]>(loadReminders());

  constructor() {
    syncAdblockState(this.settings.adblockEnabled);
  }

  get apiKey(): string {
    return effectiveTmdbKey(this.settings);
  }

  get region(): string {
    return normalizeRegion(this.settings.region);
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

  isReminded(id: number, mediaType: MediaType): boolean {
    return this.reminders.some((x) => x.id === id && x.mediaType === mediaType);
  }

  toggleReminder(reminder: UpcomingReminder): boolean {
    const wasReminded = this.isReminded(reminder.id, reminder.mediaType);
    this.reminders = toggleReminderItem(reminder);
    return !wasReminded;
  }

  removeReminder(id: number, mediaType: MediaType): void {
    this.reminders = removeReminderItem(id, mediaType);
  }
}

export const appStore = new AppStore();
