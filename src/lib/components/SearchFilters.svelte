<script lang="ts">
  import Menu from "#lib/components/ui/Menu.svelte";
  import Segmented from "#lib/components/ui/Segmented.svelte";
  import Toggle from "#lib/components/ui/Toggle.svelte";
  import StudioRow from "#lib/components/StudioRow.svelte";
  import { COMMON_GENRES, type PeriodKey, type SortKey } from "#lib/tmdb";
  import { REGION_OPTIONS } from "#lib/upcoming";
  import type { MediaType } from "#lib/types";

  const SORTS = [
    { label: "Most Popular", value: "popular" },
    { label: "Most Viewed", value: "views" },
    { label: "Top Rated", value: "rating" },
  ];
  const PERIODS = [
    { label: "All Time", value: "all" },
    { label: "This Week", value: "week" },
    { label: "This Month", value: "month" },
    { label: "This Year", value: "year" },
  ];
  const MONTHS = [
    { label: "All Months", value: "" },
    { label: "January", value: "1" },
    { label: "February", value: "2" },
    { label: "March", value: "3" },
    { label: "April", value: "4" },
    { label: "May", value: "5" },
    { label: "June", value: "6" },
    { label: "July", value: "7" },
    { label: "August", value: "8" },
    { label: "September", value: "9" },
    { label: "October", value: "10" },
    { label: "November", value: "11" },
    { label: "December", value: "12" },
  ];

  let {
    query = $bindable(),
    mediaType = $bindable(),
    genreId = $bindable(),
    country = $bindable(),
    year = $bindable(),
    month = $bindable(),
    sort = $bindable(),
    period = $bindable(),
    hdOnly = $bindable(),
    companyIds = $bindable(),
    hasChannel,
    channelName,
    onClearChannel,
  }: {
    query: string;
    mediaType: "all" | MediaType;
    genreId: number | undefined;
    country: string;
    year: string;
    month: number | undefined;
    sort: SortKey;
    period: PeriodKey;
    hdOnly: boolean;
    companyIds: number[];
    hasChannel: boolean;
    channelName: string;
    onClearChannel: () => void;
  } = $props();
</script>

<header class="filters-bar">
  <div class="search-line">
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </svg>
    <input
      type="search"
      class="search-input"
      bind:value={query}
      placeholder="What are you looking for?"
      aria-label="Search titles"
    />
  </div>

  <div class="filter-row">
    <Segmented
      label="Media type"
      bind:value={mediaType}
      options={[
        { label: "All", value: "all" },
        { label: "Movies", value: "movie" },
        { label: "TV Shows", value: "tv" },
      ]}
    />

    <Menu
      label="Filter by genre"
      selected={String(genreId ?? "")}
      items={[{ label: "All Genres", value: "" }, ...COMMON_GENRES.map((g) => ({ label: g.name, value: String(g.id) }))]}
      onselect={(v) => (genreId = v ? Number(v) : undefined)}
    >{COMMON_GENRES.find((g) => g.id === genreId)?.name ?? "All Genres"}</Menu>

    <Menu
      label="Filter by country"
      selected={country}
      items={[{ label: "All Countries", value: "" }, ...REGION_OPTIONS.map((r) => ({ label: r.name, value: r.code }))]}
      onselect={(v) => (country = v)}
    >{REGION_OPTIONS.find((r) => r.code === country)?.name ?? "All Countries"}</Menu>

    <Menu
      label="Sort by"
      selected={sort}
      disabled={!!query.trim()}
      items={SORTS}
      onselect={(v) => (sort = v === "rating" || v === "views" ? v : "popular")}
    >{SORTS.find((s) => s.value === sort)?.label}</Menu>

    <Menu
      label="Release period"
      selected={period}
      disabled={!!query.trim()}
      items={PERIODS}
      onselect={(v) => {
        period = v === "week" || v === "month" || v === "year" ? v : "all";
        if (period !== "all") {
          year = "";
          month = undefined;
        }
      }}
    >{PERIODS.find((o) => o.value === period)?.label}</Menu>

    <Menu
      label="Release month"
      selected={String(month ?? "")}
      items={MONTHS}
      onselect={(v) => {
        const n = v ? Number(v) : 0;
        month = Number.isInteger(n) && n >= 1 && n <= 12 ? n : undefined;
        if (month) period = "all";
      }}
    >{MONTHS.find((m) => m.value === String(month ?? ""))?.label ?? "All Months"}</Menu>

    <input
      type="text"
      class="year-input"
      inputmode="numeric"
      maxlength="4"
      placeholder="Year"
      value={year}
      oninput={(e) => {
        year = e.currentTarget.value;
        if (/^\d{4}$/.test(year.trim())) period = "all";
      }}
      aria-label="Release year"
    />

    <div class="hd-filter">
      <Toggle label="HD Only" bind:checked={hdOnly} />
    </div>

    {#if hasChannel}
      <button type="button" class="channel-chip" onclick={onClearChannel}>
        {channelName || "Channel"} ×
      </button>
    {/if}
  </div>
  <StudioRow bind:companyIds />
</header>

<style>
  .filters-bar {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    margin-bottom: 1.75rem;
  }

  .search-line {
    display: flex;
    align-items: center;
    gap: 12px;
    border-bottom: 1px solid var(--border-strong);
    padding-bottom: 0.7rem;
    color: var(--text-muted);
    transition: border-color 160ms ease, box-shadow 160ms ease;
  }

  .search-line:focus-within {
    border-bottom-color: var(--cyan);
    box-shadow: 0 2px 0 0 var(--cyan);
  }

  .search-input {
    width: 100%;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text);
    font-size: 1.15rem;
  }

  .search-input::placeholder { color: var(--text-muted); }

  .filter-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1.25rem;
    align-items: center;
  }

  .channel-chip {
    border: 1px solid rgba(0, 207, 255, 0.45);
    background: rgba(91, 124, 255, 0.16);
    color: var(--text);
    border-radius: 999px;
    padding: 4px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .year-input {
    width: 92px;
    height: 36px;
    padding: 0 0.75rem;
    border-radius: 4px;
    border: 1px solid var(--border);
    background: var(--bg-panel);
    font-size: 0.84rem;
  }

  .hd-filter {
    font-size: 0.84rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  @media (max-width: 600px) {
    .search-input { font-size: 1rem; min-height: 44px; }
    .channel-chip { min-height: 44px; }
    .year-input { width: 84px; height: 44px; font-size: 1rem; }
  }
</style>
