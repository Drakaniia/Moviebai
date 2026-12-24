import type { AppSettings, DownloadQualityPref, MediaItem, PlaybackQualityPref, ProviderType, SourceProvider, UpcomingReminder, WatchProgress } from "./types.ts";
import { DEFAULT_PROVIDERS } from "./default-providers.ts";
import { normalizeRegion } from "./upcoming.ts";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEYS = {
  settings: "moviebai.settings.v1",
  watchlist: "moviebai.watchlist.v1",
  progress: "moviebai.progress.v1",
  reminders: "moviebai.reminders.v1",
} as const;

const MAX_PROGRESS_ITEMS = 30;
const DOWNLOAD_QUALITIES = new Set<DownloadQualityPref>(["ask", "best", "1080", "720", "480"]);
const PLAYBACK_QUALITIES = new Set<PlaybackQualityPref>(["auto", "1080", "720", "480"]);

function getDefaultStorage(): StorageLike | null {
  if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
    return globalThis.localStorage;
  }
  return null;
}

function readJson<T>(storage: StorageLike | null, key: string, fallback: T): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(storage: StorageLike | null, key: string, value: unknown): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors so playback stays uninterrupted
  }
}

export function getEnvTmdbKey(): string {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return env?.VITE_TMDB_API_KEY?.trim() ?? "";
  } catch {
    return "";
  }
}

export function parseProvidersJson(raw: string): SourceProvider[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item, idx) => ({
        id: String(item.id || `default-${idx + 1}`),
        name: String(item.name || `Server ${idx + 1}`),
        type: (item.type || "embed-template") as ProviderType,
        url: String(item.url || "").trim(),
        tvUrl: typeof item.tvUrl === "string" ? item.tvUrl.trim() : undefined,
        apiKey: typeof item.apiKey === "string" ? item.apiKey.trim() : undefined,
        enabled: item.enabled !== false,
      }))
      .filter((p) => /^https?:\/\//i.test(p.url));
  } catch {
    return [];
  }
}

export function getEnvDefaultProviders(): SourceProvider[] {
  let configured: string | undefined;
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    configured = env?.VITE_DEFAULT_PROVIDERS;
  } catch {
    // Non-Vite runtimes use the bundled providers.
  }
  return configured?.trim()
    ? parseProvidersJson(configured)
    : DEFAULT_PROVIDERS.map((provider) => ({ ...provider }));
}

export function mergeProviders(
  defaults: SourceProvider[],
  saved: SourceProvider[],
): SourceProvider[] {
  if (saved.length === 0) return defaults;
  const seen = new Set(saved.map((p) => p.id));
  return [...saved, ...defaults.filter((d) => !seen.has(d.id))];
}

export function loadSettings(
  storage: StorageLike | null = getDefaultStorage(),
  defaults: SourceProvider[] = getEnvDefaultProviders(),
): AppSettings {
  const saved = readJson<Partial<AppSettings>>(storage, KEYS.settings, {});
  const savedProviders = Array.isArray(saved.providers) ? saved.providers : [];
  return {
    tmdbApiKey: saved.tmdbApiKey?.trim() ?? "",
    useRustProxy: saved.useRustProxy ?? true,
    adblockEnabled: saved.adblockEnabled ?? true,
    showServerPicker: saved.showServerPicker ?? true,
    defaultServerId: saved.defaultServerId?.trim() ?? "builtin-vidfast",
    defaultDownloadQuality:
      saved.defaultDownloadQuality && DOWNLOAD_QUALITIES.has(saved.defaultDownloadQuality)
        ? saved.defaultDownloadQuality
        : "ask",
    defaultPlaybackQuality:
      saved.defaultPlaybackQuality && PLAYBACK_QUALITIES.has(saved.defaultPlaybackQuality)
        ? saved.defaultPlaybackQuality
        : "auto",
    // 0.8.0 saved "" for off/unset; it now means English, and off is "off".
    subtitleLanguage:
      typeof saved.subtitleLanguage === "string" && /^[a-z]{3}$/.test(saved.subtitleLanguage)
        ? saved.subtitleLanguage
        : "eng",
    showSubtitleControls: saved.showSubtitleControls !== false,
    tvMode: saved.tvMode === true,
    autoplayTrailers: saved.autoplayTrailers !== false,
    region: normalizeRegion(saved.region),
    providers: mergeProviders(defaults, savedProviders),
  };
}

export function saveSettings(
  settings: AppSettings,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  writeJson(storage, KEYS.settings, settings);
}

export function effectiveTmdbKey(settings: AppSettings): string {
  return settings.tmdbApiKey.trim() || getEnvTmdbKey();
}

export function loadWatchlist(storage: StorageLike | null = getDefaultStorage()): MediaItem[] {
  const list = readJson<MediaItem[]>(storage, KEYS.watchlist, []);
  return Array.isArray(list) ? list : [];
}

export function toggleWatchlistItem(
  item: MediaItem,
  storage: StorageLike | null = getDefaultStorage(),
): MediaItem[] {
  const current = loadWatchlist(storage);
  const exists = current.some((x) => x.id === item.id && x.mediaType === item.mediaType);
  const next = exists
    ? current.filter((x) => !(x.id === item.id && x.mediaType === item.mediaType))
    : [item, ...current];
  writeJson(storage, KEYS.watchlist, next);
  return next;
}

export function loadWatchProgress(
  storage: StorageLike | null = getDefaultStorage(),
): WatchProgress[] {
  const items = readJson<WatchProgress[]>(storage, KEYS.progress, []);
  return Array.isArray(items)
    ? items.sort((a, b) => b.updatedAt - a.updatedAt)
    : [];
}

export function upsertWatchProgress(
  entry: WatchProgress,
  storage: StorageLike | null = getDefaultStorage(),
): WatchProgress[] {
  const current = loadWatchProgress(storage);
  const filtered = current.filter(
    (x) => !(x.id === entry.id && x.mediaType === entry.mediaType),
  );
  // Drop entries that are essentially finished (>95%) so Continue Watching stays clean
  const ratio = entry.duration > 0 ? entry.position / entry.duration : 0;
  const next =
    ratio >= 0.95 && entry.mediaType === "movie"
      ? filtered
      : [entry, ...filtered].slice(0, MAX_PROGRESS_ITEMS);
  writeJson(storage, KEYS.progress, next);
  return next;
}

export function removeWatchProgress(
  id: number,
  mediaType: "movie" | "tv",
  storage: StorageLike | null = getDefaultStorage(),
): WatchProgress[] {
  const next = loadWatchProgress(storage).filter(
    (x) => !(x.id === id && x.mediaType === mediaType),
  );
  writeJson(storage, KEYS.progress, next);
  return next;
}

export function loadReminders(storage: StorageLike | null = getDefaultStorage()): UpcomingReminder[] {
  const list = readJson<UpcomingReminder[]>(storage, KEYS.reminders, []);
  return Array.isArray(list) ? list : [];
}

export function toggleReminderItem(
  reminder: UpcomingReminder,
  storage: StorageLike | null = getDefaultStorage(),
): UpcomingReminder[] {
  const current = loadReminders(storage);
  const exists = current.some((x) => x.id === reminder.id && x.mediaType === reminder.mediaType);
  const next = exists
    ? current.filter((x) => !(x.id === reminder.id && x.mediaType === reminder.mediaType))
    : [reminder, ...current];
  writeJson(storage, KEYS.reminders, next);
  return next;
}

export function removeReminderItem(
  id: number,
  mediaType: "movie" | "tv",
  storage: StorageLike | null = getDefaultStorage(),
): UpcomingReminder[] {
  const next = loadReminders(storage).filter((x) => !(x.id === id && x.mediaType === mediaType));
  writeJson(storage, KEYS.reminders, next);
  return next;
}

export function formatProgressSubtitle(entry: WatchProgress): string {
  const mins = Math.floor(entry.position / 60);
  if (entry.mediaType === "tv" && entry.season && entry.episode) {
    return mins > 0
      ? `S${entry.season} · E${entry.episode} · ${mins}m`
      : `S${entry.season} · E${entry.episode}`;
  }
  return mins > 0 ? `${mins}m watched` : "Resume";
}
