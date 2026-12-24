import type { MediaItem, UpcomingReleaseKind, UpcomingReminder } from "./types.ts";

export const DEFAULT_REGION = "PH";

export interface RegionOption {
  code: string;
  name: string;
}

export const REGION_OPTIONS: RegionOption[] = [
  { code: "PH", name: "Philippines" },
  { code: "US", name: "United States" },
  { code: "JP", name: "Japan" },
  { code: "KR", name: "South Korea" },
  { code: "SG", name: "Singapore" },
  { code: "MY", name: "Malaysia" },
  { code: "TH", name: "Thailand" },
  { code: "ID", name: "Indonesia" },
  { code: "IN", name: "India" },
  { code: "AU", name: "Australia" },
  { code: "GB", name: "United Kingdom" },
  { code: "CA", name: "Canada" },
  { code: "DE", name: "Germany" },
  { code: "FR", name: "France" },
  { code: "MX", name: "Mexico" },
  { code: "BR", name: "Brazil" },
];

export const VALID_REGIONS = new Set(REGION_OPTIONS.map((r) => r.code));

export function normalizeRegion(code: string | undefined): string {
  const upper = (code ?? "").trim().toUpperCase();
  return VALID_REGIONS.has(upper) ? upper : DEFAULT_REGION;
}

export function regionLabel(code: string | undefined): string {
  const norm = normalizeRegion(code);
  return REGION_OPTIONS.find((r) => r.code === norm)?.name ?? norm;
}

export type UpcomingWindow = "week" | "month" | "season" | "all";
export type UpcomingKindFilter = "all" | "cinema" | "digital";
export type UpcomingViewMode = "grid" | "calendar" | "schedule";
export type AnimeSeason = "WINTER" | "SPRING" | "SUMMER" | "FALL";

export interface UpcomingItem extends MediaItem {
  releaseKind: UpcomingReleaseKind;
  airingAt?: number;
  nextEpisode?: number;
  region?: string;
}

export interface UpcomingGroup {
  dateKey: string;
  label: string;
  monthLabel: string;
  items: UpcomingItem[];
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SEASONS: AnimeSeason[] = ["WINTER", "SPRING", "SUMMER", "FALL"];
const SEASON_LABELS: Record<AnimeSeason, string> = {
  WINTER: "Winter",
  SPRING: "Spring",
  SUMMER: "Summer",
  FALL: "Fall",
};

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));
}

function parseUtcDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function nextSeasonInfo(now = new Date()): {
  season: AnimeSeason;
  year: number;
  from: string;
  to: string;
  label: string;
} {
  const currentIdx = Math.floor(now.getUTCMonth() / 3);
  const nextIdx = (currentIdx + 1) % 4;
  const year = now.getUTCFullYear() + (nextIdx === 0 ? 1 : 0);
  const season = SEASONS[nextIdx];
  const startMonth = nextIdx * 3;
  const from = toIsoDate(new Date(Date.UTC(year, startMonth, 1)));
  const to = toIsoDate(new Date(Date.UTC(year, startMonth + 3, 0)));
  return { season, year, from, to, label: `${SEASON_LABELS[season]} ${year}` };
}

export function upcomingWindowRange(
  window: UpcomingWindow,
  now = new Date(),
): { from: string; to: string; label: string } {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const from = toIsoDate(today);
  if (window === "week") {
    return { from, to: toIsoDate(addUtcDays(today, 7)), label: "This Week" };
  }
  if (window === "month") {
    return { from, to: toIsoDate(addUtcDays(today, 30)), label: "This Month" };
  }
  if (window === "season") {
    const next = nextSeasonInfo(now);
    return { from: next.from, to: next.to, label: next.label };
  }
  return { from, to: toIsoDate(addUtcDays(today, 180)), label: "Next 6 Months" };
}

export function formatReleaseDate(iso: string | undefined, now = new Date()): string {
  if (!iso) return "TBA";
  const dt = parseUtcDate(iso);
  if (!dt) return "TBA";
  const base = `${MONTH_SHORT[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
  return dt.getUTCFullYear() !== now.getUTCFullYear() ? `${base}, ${dt.getUTCFullYear()}` : base;
}

export function releaseKindLabel(kind: UpcomingReleaseKind): string {
  if (kind === "cinema") return "In Cinemas";
  if (kind === "tv") return "TV Series";
  return "Digital";
}

export function formatCountdownMs(diffMs: number): string {
  if (diffMs <= 0) return "Now";
  const totalMins = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMins / 1440);
  const hours = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

export function countdownLabel(item: Pick<UpcomingItem, "releaseDate" | "airingAt" | "nextEpisode">, now = new Date()): string {
  if (typeof item.airingAt === "number" && item.airingAt > 0) {
    const diffMs = item.airingAt * 1000 - now.getTime();
    const ep = item.nextEpisode ? `Ep ${item.nextEpisode} · ` : "";
    return diffMs <= 0 ? `${ep}Aired` : `${ep}${formatCountdownMs(diffMs)}`;
  }
  const dt = parseUtcDate(item.releaseDate || "");
  if (!dt) return "TBA";
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const days = Math.round((dt.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return "Released";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days <= 60) return `In ${days}d`;
  return formatReleaseDate(item.releaseDate, now);
}

export function upcomingSortKey(item: Pick<UpcomingItem, "releaseDate" | "airingAt">): number {
  if (typeof item.airingAt === "number" && item.airingAt > 0) return item.airingAt * 1000;
  const dt = parseUtcDate(item.releaseDate || "");
  return dt ? dt.getTime() : Number.MAX_SAFE_INTEGER;
}

export function filterUpcomingItems(
  items: UpcomingItem[],
  opts: { window: UpcomingWindow; kind: UpcomingKindFilter },
  now = new Date(),
): UpcomingItem[] {
  const { from, to } = upcomingWindowRange(opts.window, now);
  const seen = new Set<string>();
  const out: UpcomingItem[] = [];

  for (const item of items) {
    const key = `${item.mediaType}:${item.id}:${item.nextEpisode ?? 0}`;
    if (seen.has(key)) continue;

    if (opts.kind === "cinema" && item.releaseKind !== "cinema") continue;
    if (opts.kind === "digital" && item.releaseKind === "cinema") continue;

    if (opts.window !== "all") {
      const dateStr = item.airingAt
        ? toIsoDate(new Date(item.airingAt * 1000))
        : (item.releaseDate || "").slice(0, 10);
      if (!dateStr || dateStr < from || dateStr > to) continue;
    }

    seen.add(key);
    out.push(item);
  }

  return out.sort((a, b) => {
    const diff = upcomingSortKey(a) - upcomingSortKey(b);
    if (diff !== 0) return diff;
    return b.voteAverage - a.voteAverage || a.title.localeCompare(b.title);
  });
}

export function groupUpcomingByDate(items: UpcomingItem[], now = new Date()): UpcomingGroup[] {
  const sorted = [...items].sort((a, b) => upcomingSortKey(a) - upcomingSortKey(b));
  const groups = new Map<string, UpcomingGroup>();

  for (const item of sorted) {
    const dateKey = item.airingAt
      ? toIsoDate(new Date(item.airingAt * 1000))
      : (/^\d{4}-\d{2}-\d{2}/.test(item.releaseDate) ? item.releaseDate.slice(0, 10) : "TBA");

    let group = groups.get(dateKey);
    if (!group) {
      const dt = dateKey === "TBA" ? null : parseUtcDate(dateKey);
      const label = dt
        ? `${DAY_SHORT[dt.getUTCDay()]}, ${MONTH_SHORT[dt.getUTCMonth()]} ${dt.getUTCDate()}${dt.getUTCFullYear() !== now.getUTCFullYear() ? `, ${dt.getUTCFullYear()}` : ""}`
        : "Date TBA";
      const monthLabel = dt ? `${MONTH_LONG[dt.getUTCMonth()]} ${dt.getUTCFullYear()}` : "To Be Announced";
      group = { dateKey, label, monthLabel, items: [] };
      groups.set(dateKey, group);
    }
    group.items.push(item);
  }

  return [...groups.values()];
}

export function toReminder(item: UpcomingItem, nowMs = Date.now()): UpcomingReminder {
  return {
    id: item.id,
    mediaType: item.mediaType,
    title: item.title,
    posterPath: item.posterPath,
    backdropPath: item.backdropPath,
    releaseDate: item.releaseDate,
    releaseKind: item.releaseKind,
    ...(item.airingAt ? { airingAt: item.airingAt } : {}),
    ...(item.nextEpisode ? { nextEpisode: item.nextEpisode } : {}),
    addedAt: nowMs,
  };
}

export function dueReminders(reminders: UpcomingReminder[], now = new Date()): UpcomingReminder[] {
  const today = toIsoDate(now);
  const soonMs = now.getTime() + 86_400_000;
  return reminders.filter((r) => {
    if (r.airingAt) {
      const ms = r.airingAt * 1000;
      return ms >= now.getTime() - 86_400_000 && ms <= soonMs;
    }
    const date = (r.releaseDate || "").slice(0, 10);
    if (!date) return false;
    const tomorrow = toIsoDate(addUtcDays(now, 1));
    return date === today || date === tomorrow;
  });
}
