<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import MediaCard from "$lib/components/MediaCard.svelte";
  import { appStore } from "$lib/state.svelte";
  import { COMMON_GENRES, searchOrDiscover, type PeriodKey, type SortKey } from "$lib/tmdb";
  import type { MediaItem, MediaType } from "$lib/types";

  function parseTypeParam(raw: string | null): "all" | MediaType {
    if (raw === "movie" || raw === "tv") return raw;
    return "all";
  }

  function parseSortParam(raw: string | null): SortKey {
    return raw === "rating" || raw === "views" ? raw : "popular";
  }

  function parsePeriodParam(raw: string | null): PeriodKey {
    return raw === "week" || raw === "month" || raw === "year" ? raw : "all";
  }

  function parseIntParam(raw: string | null): number | undefined {
    if (!raw) return undefined;
    const n = Number(raw);
    return Number.isInteger(n) && n > 0 ? n : undefined;
  }

  let query = $state(page.url.searchParams.get("q") ?? "");
  let mediaType = $state<"all" | MediaType>(parseTypeParam(page.url.searchParams.get("type")));
  let genreId = $state<number | undefined>(parseIntParam(page.url.searchParams.get("genre")));
  let year = $state(page.url.searchParams.get("year") ?? "");
  let providerId = $state<number | undefined>(parseIntParam(page.url.searchParams.get("provider")));
  let companyId = $state<number | undefined>(parseIntParam(page.url.searchParams.get("company")));
  let channelName = $state(page.url.searchParams.get("channel") ?? "");
  let sort = $state<SortKey>(parseSortParam(page.url.searchParams.get("sort")));
  let period = $state<PeriodKey>(parsePeriodParam(page.url.searchParams.get("period")));

  let results = $state<MediaItem[]>([]);
  let loading = $state(false);
  let error = $state("");

  let lastUrlSearch = page.url.search;

  $effect(() => {
    const currentSearch = page.url.search;
    if (currentSearch === lastUrlSearch) return;
    lastUrlSearch = currentSearch;

    const params = page.url.searchParams;
    query = params.get("q") ?? "";
    mediaType = parseTypeParam(params.get("type"));
    genreId = parseIntParam(params.get("genre"));
    year = params.get("year") ?? "";
    providerId = parseIntParam(params.get("provider"));
    companyId = parseIntParam(params.get("company"));
    channelName = params.get("channel") ?? "";
    sort = parseSortParam(params.get("sort"));
    period = parsePeriodParam(params.get("period"));
  });

  $effect(() => {
    const key = appStore.apiKey;
    const currentQuery = query;
    const currentType = mediaType;
    const currentGenre = genreId;
    const currentYear = year.trim();
    const currentProvider = providerId;
    const currentCompany = companyId;
    const currentSort = sort;
    const currentPeriod = period;

    let cancelled = false;
    loading = true;
    error = "";

    const timer = setTimeout(() => {
      // Keep active filters in the URL so Back from /watch restores this search.
      const validYear = /^\d{4}$/.test(currentYear) ? currentYear : undefined;
      const params = new URLSearchParams(page.url.searchParams);
      if (currentQuery.trim()) params.set("q", currentQuery.trim());
      else params.delete("q");
      if (currentType !== "all") params.set("type", currentType);
      else params.delete("type");
      if (currentGenre) params.set("genre", String(currentGenre));
      else params.delete("genre");
      if (validYear) params.set("year", validYear);
      else params.delete("year");
      if (currentProvider) params.set("provider", String(currentProvider));
      else params.delete("provider");
      if (currentCompany) params.set("company", String(currentCompany));
      else params.delete("company");
      if (!currentProvider && !currentCompany) params.delete("channel");
      if (currentSort !== "popular") params.set("sort", currentSort);
      else params.delete("sort");
      if (currentPeriod !== "all") params.set("period", currentPeriod);
      else params.delete("period");
      const qs = params.toString();
      if (qs !== page.url.search.slice(1)) {
        lastUrlSearch = qs ? `?${qs}` : "";
        goto(`/search${lastUrlSearch}`, { replaceState: true, keepFocus: true, noScroll: true });
      }
      searchOrDiscover(key, {
        query: currentQuery,
        mediaType: currentType,
        genreId: currentGenre,
        year: validYear,
        providerId: currentProvider,
        companyId: currentCompany,
        sort: currentSort,
        period: currentPeriod,
      })
        .then((res) => {
          if (cancelled) return;
          results = res.items;
        })
        .catch((err) => {
          if (cancelled) return;
          error = err instanceof Error ? err.message : "Search failed";
        })
        .finally(() => {
          if (!cancelled) loading = false;
        });
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
</script>

<div class="explore-page">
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
      <div class="segmented" role="group" aria-label="Media type">
        <button type="button" class:active={mediaType === "all"} onclick={() => (mediaType = "all")}>
          ALL
        </button>
        <button
          type="button"
          class:active={mediaType === "movie"}
          onclick={() => (mediaType = "movie")}
        >
          MOVIES
        </button>
        <button type="button" class:active={mediaType === "tv"} onclick={() => (mediaType = "tv")}>
          TV SHOWS
        </button>
      </div>

      <select
        aria-label="Filter by genre"
        value={genreId ?? ""}
        onchange={(e) => (genreId = e.currentTarget.value ? Number(e.currentTarget.value) : undefined)}
      >
        <option value="">All Genres</option>
        {#each COMMON_GENRES as g (g.id)}
          <option value={g.id}>{g.name}</option>
        {/each}
      </select>

      <select aria-label="Sort by" bind:value={sort} disabled={!!query.trim()}>
        <option value="popular">Most Popular</option>
        <option value="views">Most Viewed</option>
        <option value="rating">Top Rated</option>
      </select>

      <select
        aria-label="Release period"
        value={period}
        onchange={(e) => {
          period = parsePeriodParam(e.currentTarget.value);
          if (period !== "all") year = "";
        }}
        disabled={!!query.trim()}
      >
        <option value="all">All Time</option>
        <option value="week">This Week</option>
        <option value="month">This Month</option>
        <option value="year">This Year</option>
      </select>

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

      {#if providerId || companyId}
        <button
          type="button"
          class="channel-chip"
          onclick={() => {
            providerId = undefined;
            companyId = undefined;
            channelName = "";
          }}
        >
          {channelName || "Channel"} ×
        </button>
      {/if}
    </div>
  </header>

  {#if error}
    <div class="empty-state">
      <h3>Search unavailable</h3>
      <p>{error}</p>
    </div>
  {:else if loading && results.length === 0}
    <p class="status" role="status" aria-live="polite">Searching...</p>
  {:else if results.length === 0}
    <div class="empty-state">
      <h3>No matching titles</h3>
      <p>Try a different search term or clear one of your filters.</p>
    </div>
  {:else}
    <div class="grid">
      {#each results as item (`${item.mediaType}-${item.id}`)}
        <MediaCard {item} />
      {/each}
    </div>
  {/if}
</div>

<style>
  .explore-page {
    padding: 1.4rem var(--rail-pad) 2rem;
  }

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

  .search-input::placeholder {
    color: var(--text-muted);
  }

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

  .segmented {
    display: inline-flex;
    gap: 1.25rem;
  }

  .segmented button {
    position: relative;
    border: 0;
    background: transparent;
    padding: 4px 0 6px;
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.14em;
    color: var(--text-muted);
    transition: color 160ms ease;
  }

  .segmented button:hover,
  .segmented button.active {
    color: var(--text);
  }

  .segmented button::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 1px;
    background: var(--text);
    transform: scaleX(0);
    transition: transform 200ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }

  .segmented button.active::after {
    transform: scaleX(1);
  }

  select,
  .year-input {
    height: 36px;
    padding: 0 0.75rem;
    border-radius: 4px;
    border: 1px solid var(--border);
    background: var(--bg-panel);
    font-size: 0.84rem;
  }

  .year-input {
    width: 92px;
  }

  .status {
    color: var(--text-muted);
    padding-block: 3rem;
    text-align: center;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    font-size: 0.8rem;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 10px;
  }

  @media (max-width: 1180px) {
    .grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  @media (max-width: 880px) {
    .grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 600px) {
    .explore-page {
      padding: 1rem var(--rail-pad) 1.5rem;
    }

    .search-input {
      font-size: 1rem;
      min-height: 44px;
    }

    .segmented {
      width: 100%;
      justify-content: space-between;
    }

    .segmented button,
    .channel-chip {
      min-height: 44px;
    }

    select {
      flex: 1;
      min-width: 0;
      height: 44px;
      font-size: 1rem;
    }

    .year-input {
      width: 84px;
      height: 44px;
      font-size: 1rem;
    }

    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
