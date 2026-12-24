import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countdownLabel,
  dueReminders,
  filterUpcomingItems,
  formatReleaseDate,
  groupUpcomingByDate,
  nextSeasonInfo,
  normalizeRegion,
  toReminder,
  upcomingWindowRange,
  type UpcomingItem,
} from "./upcoming.ts";
import { loadReminders, loadSettings, removeReminderItem, toggleReminderItem, type StorageLike } from "./storage.ts";
import { pickRegionRelease } from "./tmdb-upcoming.ts";

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

const makeItem = (overrides: Partial<UpcomingItem>): UpcomingItem => ({
  id: 1,
  mediaType: "movie",
  title: "Test Movie",
  overview: "",
  posterPath: null,
  backdropPath: null,
  releaseDate: "2026-12-28",
  voteAverage: 7.5,
  genreIds: [],
  releaseKind: "cinema",
  ...overrides,
});

describe("upcoming helpers", () => {
  it("normalizes region codes with PH as default", () => {
    assert.equal(normalizeRegion(undefined), "PH");
    assert.equal(normalizeRegion("us"), "US");
    assert.equal(normalizeRegion("ZZ"), "PH");
  });

  it("rolls next season over to Winter next year in December", () => {
    const dec = new Date("2026-12-24T04:00:00Z");
    assert.deepEqual(nextSeasonInfo(dec), {
      season: "WINTER",
      year: 2027,
      from: "2027-01-01",
      to: "2027-03-31",
      label: "Winter 2027",
    });
    const apr = new Date("2026-04-10T00:00:00Z");
    assert.equal(nextSeasonInfo(apr).season, "SUMMER");
    assert.equal(nextSeasonInfo(apr).label, "Summer 2026");
  });

  it("builds accurate date ranges for week, month, season, and all", () => {
    const now = new Date("2026-12-24T04:00:00Z");
    assert.deepEqual(upcomingWindowRange("week", now), { from: "2026-12-24", to: "2026-12-31", label: "This Week" });
    assert.equal(upcomingWindowRange("month", now).to, "2027-01-23");
    assert.equal(upcomingWindowRange("season", now).from, "2027-01-01");
    assert.equal(upcomingWindowRange("all", now).to, "2027-06-22");
  });

  it("formats countdown labels and release dates", () => {
    const now = new Date("2026-12-24T04:00:00Z");
    assert.equal(countdownLabel({ releaseDate: "2026-12-24" }, now), "Today");
    assert.equal(countdownLabel({ releaseDate: "2026-12-25" }, now), "Tomorrow");
    assert.equal(countdownLabel({ releaseDate: "2026-12-29" }, now), "In 5d");
    assert.equal(countdownLabel({ releaseDate: "2027-04-10" }, now), "Apr 10, 2027");
    assert.equal(countdownLabel({ releaseDate: "" }, now), "TBA");
    assert.equal(
      countdownLabel({ releaseDate: "", airingAt: Math.floor(now.getTime() / 1000) + 3 * 3600 + 25 * 60, nextEpisode: 4 }, now),
      "Ep 4 · 3h 25m",
    );
    assert.equal(formatReleaseDate("2027-01-08", now), "Jan 8, 2027");
  });

  it("filters by window and release kind and sorts chronologically", () => {
    const now = new Date("2026-12-24T04:00:00Z");
    const items = [
      makeItem({ id: 1, title: "Cinema Jan", releaseDate: "2027-01-10", releaseKind: "cinema" }),
      makeItem({ id: 2, title: "Cinema Week", releaseDate: "2026-12-28", releaseKind: "cinema" }),
      makeItem({ id: 3, title: "Digital Week", releaseDate: "2026-12-26", releaseKind: "digital" }),
      makeItem({ id: 4, title: "TV Season", mediaType: "tv", releaseDate: "2027-02-01", releaseKind: "tv" }),
    ];

    assert.deepEqual(
      filterUpcomingItems(items, { window: "week", kind: "all" }, now).map((i) => i.id),
      [3, 2],
    );
    assert.deepEqual(
      filterUpcomingItems(items, { window: "week", kind: "cinema" }, now).map((i) => i.id),
      [2],
    );
    assert.deepEqual(
      filterUpcomingItems(items, { window: "season", kind: "digital" }, now).map((i) => i.id),
      [4],
    );
  });

  it("groups items by date with TBA last", () => {
    const now = new Date("2026-12-24T04:00:00Z");
    const groups = groupUpcomingByDate(
      [
        makeItem({ id: 1, releaseDate: "" }),
        makeItem({ id: 2, releaseDate: "2026-12-28" }),
        makeItem({ id: 3, releaseDate: "2026-12-28" }),
        makeItem({ id: 4, releaseDate: "2026-12-26" }),
      ],
      now,
    );
    assert.deepEqual(groups.map((g) => g.dateKey), ["2026-12-26", "2026-12-28", "TBA"]);
    assert.equal(groups[1].items.length, 2);
  });

  it("picks regional release date and kind preferring the selected country", () => {
    const now = new Date("2026-12-24T04:00:00Z");
    const picked = pickRegionRelease(
      [
        { iso_3166_1: "US", release_dates: [{ type: 3, release_date: "2026-12-25T00:00:00Z" }] },
        { iso_3166_1: "PH", release_dates: [{ type: 3, release_date: "2027-01-08T00:00:00Z" }] },
      ],
      "PH",
      "2026-12-25",
      now,
    );
    assert.deepEqual(picked, { date: "2027-01-08", kind: "cinema" });

    const digital = pickRegionRelease(
      [{ iso_3166_1: "US", release_dates: [{ type: 4, release_date: "2027-01-02T00:00:00Z" }] }],
      "PH",
      "2027-01-02",
      now,
    );
    assert.deepEqual(digital, { date: "2027-01-02", kind: "digital" });
  });

  it("persists region and reminders and detects due reminders", () => {
    const store = memoryStorage();
    assert.equal(loadSettings(store).region, "PH");
    const r = toReminder(makeItem({ id: 77, releaseDate: "2026-12-25" }), 1000);
    toggleReminderItem(r, store);
    assert.equal(loadReminders(store).length, 1);
    assert.equal(dueReminders(loadReminders(store), new Date("2026-12-24T04:00:00Z")).length, 1);
    assert.equal(dueReminders(loadReminders(store), new Date("2026-12-20T04:00:00Z")).length, 0);
    removeReminderItem(77, "movie", store);
    assert.equal(loadReminders(store).length, 0);
  });
});
