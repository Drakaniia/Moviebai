<script lang="ts">
  import Menu from "#lib/components/ui/Menu.svelte";
  import Segmented from "#lib/components/ui/Segmented.svelte";
  import Toggle from "#lib/components/ui/Toggle.svelte";
  import StudioRow from "#lib/components/StudioRow.svelte";
  import {
    COMMON_GENRES,
    LANGUAGE_OPTIONS,
    MIN_RATING_OPTIONS,
    MOVIE_CERTIFICATIONS,
    type PeriodKey,
    type RuntimeKey,
    type SortKey,
  } from "#lib/tmdb";
  import { REGION_OPTIONS } from "#lib/upcoming";
  import type { MediaType } from "#lib/types";

  const SORTS = [
    { label: "Most Popular", value: "popular" },
    { label: "Most Viewed", value: "views" },
    { label: "Top Rated", value: "rating" },
  ];
  const RUNTIMES: Array<{ label: string; value: RuntimeKey }> = [
    { label: "Any Length", value: "all" },
    { label: "Under 90m", value: "short" },
    { label: "90–150m", value: "medium" },
    { label: "150m+", value: "long" },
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
    language = $bindable(),
    minRating = $bindable(),
    certification = $bindable(),
    runtime = $bindable(),
    year = $bindable(),
    month = $bindable(),
    sort = $bindable(),
    period = $bindable(),
    hdOnly = $bindable(),
    companyIds = $bindable(),
    hasChannel,
    channelName,
    onClearChannel,
    hasPerson,
    personName,
    onClearPerson,
  }: {
    query: string;
    mediaType: "all" | MediaType;
    genreId: number | undefined;
    country: string;
    language: string;
    minRating: number | undefined;
    certification: string;
    runtime: RuntimeKey;
    year: string;
    month: number | undefined;
    sort: SortKey;
    period: PeriodKey;
    hdOnly: boolean;
    companyIds: number[];
    hasChannel: boolean;
    channelName: string;
    onClearChannel: () => void;
    hasPerson: boolean;
    personName: string;
    onClearPerson: () => void;
  } = $props();

  let showMore = $state(false);
  const queryActive = $derived(Boolean(query.trim()));
  const discoverDisabled = $derived(queryActive || hasPerson);
  const certDisabled = $derived(discoverDisabled || mediaType === "tv");
  const extraActiveCount = $derived(
    (language && !discoverDisabled ? 1 : 0) +
      (minRating ? 1 : 0) +
      (certification && !certDisabled ? 1 : 0) +
      (runtime !== "all" && !discoverDisabled ? 1 : 0),
  );
</script>

<header class="filters-bar">
  <div class="search-line">
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </svg>
    <input
      type="search"
      name="q"
      autocomplete="off"
      class="search-input"
      bind:value={query}
      placeholder="Search titles or IMDb ID (tt0133093)…"
      aria-label="Search titles or IMDb ID"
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
      disabled={queryActive}
      items={SORTS}
      onselect={(v) => (sort = v === "rating" || v === "views" ? v : "popular")}
    >{queryActive ? "Most Popular" : SORTS.find((s) => s.value === sort)?.label}</Menu>

    <Menu
      label="Release period"
      selected={period}
      disabled={discoverDisabled}
      items={PERIODS}
      onselect={(v) => {
        period = v === "week" || v === "month" || v === "year" ? v : "all";
        if (period !== "all") {
          year = "";
          month = undefined;
        }
      }}
    >{discoverDisabled ? "All Time" : PERIODS.find((o) => o.value === period)?.label}</Menu>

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
      name="year"
      autocomplete="off"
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

    <button
      type="button"
      class="btn btn-secondary more-toggle"
      aria-expanded={showMore}
      onclick={() => (showMore = !showMore)}
    >
      More filters
      {#if extraActiveCount > 0}
        <span class="more-badge">{extraActiveCount}</span>
      {/if}
    </button>

    {#if hasChannel}
      <button
        type="button"
        class="channel-chip"
        aria-label={`Clear channel filter: ${channelName || "Channel"}`}
        onclick={onClearChannel}
      >
        {channelName || "Channel"} <span aria-hidden="true">×</span>
      </button>
    {/if}

    {#if hasPerson}
      <button
        type="button"
        class="channel-chip"
        aria-label={`Clear person filter: ${personName || "Person"}`}
        onclick={onClearPerson}
      >
        {personName || "Person"} <span aria-hidden="true">×</span>
      </button>
    {/if}
  </div>

  {#if showMore}
    <div class="filter-row filter-row--more">
      <Menu
        label="Filter by language"
        selected={language}
        disabled={discoverDisabled}
        items={[{ label: "All Languages", value: "" }, ...LANGUAGE_OPTIONS.map((l) => ({ label: l.name, value: l.code }))]}
        onselect={(v) => (language = v)}
      >{discoverDisabled ? "All Languages" : (LANGUAGE_OPTIONS.find((l) => l.code === language)?.name ?? "All Languages")}</Menu>

      <Menu
        label="Minimum rating"
        selected={String(minRating ?? "")}
        items={[{ label: "Any Rating", value: "" }, ...MIN_RATING_OPTIONS.map((r) => ({ label: `${r}+ ★`, value: String(r) }))]}
        onselect={(v) => (minRating = v ? Number(v) : undefined)}
      >{minRating ? `${minRating}+ ★` : "Any Rating"}</Menu>

      <Menu
        label="Age rating (movies)"
        selected={certification}
        disabled={certDisabled}
        items={[{ label: "All Ratings", value: "" }, ...MOVIE_CERTIFICATIONS.map((c) => ({ label: c, value: c }))]}
        onselect={(v) => (certification = v)}
      >{certDisabled ? "Age Rating" : (certification || "Age Rating")}</Menu>

      <Menu
        label="Filter by runtime"
        selected={runtime}
        disabled={discoverDisabled}
        items={RUNTIMES}
        onselect={(v) => (runtime = v === "short" || v === "medium" || v === "long" ? v : "all")}
      >{discoverDisabled ? "Any Length" : (RUNTIMES.find((r) => r.value === runtime)?.label ?? "Any Length")}</Menu>
    </div>
  {/if}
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

  .filter-row--more {
    padding-top: 0.75rem;
    border-top: 1px solid var(--border);
  }

  .more-toggle {
    font-size: 0.84rem;
  }

  .more-badge {
    display: inline-grid;
    place-items: center;
    min-width: 1.2rem;
    height: 1.2rem;
    padding: 0 0.3rem;
    border-radius: 999px;
    background: var(--accent);
    color: #fff;
    font-size: 0.72rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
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
    transition: background-color 140ms ease, border-color 140ms ease, transform 100ms ease;
  }

  .channel-chip:active { transform: scale(0.97); }

  @media (hover: hover) and (pointer: fine) {
    .channel-chip:hover {
      background: rgba(91, 124, 255, 0.28);
      border-color: var(--cyan);
    }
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
