<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import MediaCard from "#lib/components/MediaCard.svelte";
  import Menu from "#lib/components/ui/Menu.svelte";
  import Segmented from "#lib/components/ui/Segmented.svelte";
  import Toggle from "#lib/components/ui/Toggle.svelte";
  import { appStore } from "#lib/state.svelte";
  import {
    COMMON_GENRES,
    dedupeMedia,
    searchOrDiscover,
    type PeriodKey,
    type SearchFilterOptions,
    type SortKey,
  } from "#lib/tmdb";
  import type { MediaItem, MediaType } from "#lib/types";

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

  function parseMonthParam(raw: string | null): number | undefined {
    const n = parseIntParam(raw);
    return n && n >= 1 && n <= 12 ? n : undefined;
  }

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

  // Restoring N pages fires N requests (2N for "All"), so cap what the URL can ask for.
  function parsePageParam(raw: string | null): number {
    return Math.min(parseIntParam(raw) ?? 1, 20);
  }

  let query = $state(page.url.searchParams.get("q") ?? "");
  let mediaType = $state<"all" | MediaType>(parseTypeParam(page.url.searchParams.get("type")));
  let genreId = $state<number | undefined>(parseIntParam(page.url.searchParams.get("genre")));
  let year = $state(page.url.searchParams.get("year") ?? "");
  let month = $state<number | undefined>(parseMonthParam(page.url.searchParams.get("month")));
  let providerId = $state<number | undefined>(parseIntParam(page.url.searchParams.get("provider")));
  let companyId = $state<number | undefined>(parseIntParam(page.url.searchParams.get("company")));
  let channelName = $state(page.url.searchParams.get("channel") ?? "");
  let sort = $state<SortKey>(parseSortParam(page.url.searchParams.get("sort")));
  let period = $state<PeriodKey>(parsePeriodParam(page.url.searchParams.get("period")));
  let hdOnly = $state(page.url.searchParams.get("hd") === "1");

  let results = $state<MediaItem[]>([]);
  let loading = $state(false);
  let error = $state("");
  let pageCount = $state(1);
  let hasMore = $state(false);
  let loadingMore = $state(false);
  let loadMoreError = $state("");

  let lastUrlSearch = page.url.search;
  // Pages to load on the next full fetch; only a URL (initial or Back) asks for more than 1.
  let restorePages = parsePageParam(page.url.searchParams.get("page"));
  let fetchToken = 0;
  let lastRequest: { key: string; opts: SearchFilterOptions } | undefined;

  async function loadMore() {
    if (!lastRequest || loadingMore) return;
    const { key, opts } = lastRequest;
    const token = fetchToken;
    const next = pageCount + 1;
    loadingMore = true;
    loadMoreError = "";
    try {
      const res = await searchOrDiscover(key, opts, next);
      if (token !== fetchToken) return;
      results = dedupeMedia([...results, ...res.items]);
      hasMore = res.hasMore;
      pageCount = next;
      const params = new URLSearchParams(page.url.search);
      params.set("page", String(next));
      lastUrlSearch = `?${params}`;
      goto(`/search${lastUrlSearch}`, { replace: true, reset: false });
    } catch (err) {
      if (token === fetchToken) loadMoreError = err instanceof Error ? err.message : "Load failed";
    } finally {
      loadingMore = false;
    }
  }

  $effect(() => {
    const currentSearch = page.url.search;
    if (currentSearch === lastUrlSearch) return;
    lastUrlSearch = currentSearch;

    const params = page.url.searchParams;
    query = params.get("q") ?? "";
    mediaType = parseTypeParam(params.get("type"));
    genreId = parseIntParam(params.get("genre"));
    year = params.get("year") ?? "";
    month = parseMonthParam(params.get("month"));
    providerId = parseIntParam(params.get("provider"));
    companyId = parseIntParam(params.get("company"));
    channelName = params.get("channel") ?? "";
    sort = parseSortParam(params.get("sort"));
    period = parsePeriodParam(params.get("period"));
    hdOnly = params.get("hd") === "1";
    restorePages = parsePageParam(params.get("page"));
  });

  $effect(() => {
    const key = appStore.apiKey;
    const currentQuery = query;
    const currentType = mediaType;
    const currentGenre = genreId;
    const currentYear = year.trim();
    const currentMonth = month;
    const currentProvider = providerId;
    const currentCompany = companyId;
    const currentSort = sort;
    const currentPeriod = period;
    const currentHdOnly = hdOnly;

    let cancelled = false;
    loading = true;
    error = "";

    const timer = setTimeout(() => {
      // Keep active filters in the URL so Back from /watch restores this search.
      const validYear = /^\d{4}$/.test(currentYear) ? currentYear : undefined;
      const params = new URLSearchParams(page.url.search);
      if (currentQuery.trim()) params.set("q", currentQuery.trim());
      else params.delete("q");
      if (currentType !== "all") params.set("type", currentType);
      else params.delete("type");
      if (currentGenre) params.set("genre", String(currentGenre));
      else params.delete("genre");
      if (validYear) params.set("year", validYear);
      else params.delete("year");
      if (currentMonth) params.set("month", String(currentMonth));
      else params.delete("month");
      if (currentProvider) params.set("provider", String(currentProvider));
      else params.delete("provider");
      if (currentCompany) params.set("company", String(currentCompany));
      else params.delete("company");
      if (!currentProvider && !currentCompany) params.delete("channel");
      if (currentSort !== "popular") params.set("sort", currentSort);
      else params.delete("sort");
      if (currentPeriod !== "all") params.set("period", currentPeriod);
      else params.delete("period");
      if (currentHdOnly) params.set("hd", "1");
      else params.delete("hd");
      const pages = restorePages;
      restorePages = 1;
      if (pages > 1) params.set("page", String(pages));
      else params.delete("page");
      const qs = params.toString();
      if (qs !== page.url.search.slice(1)) {
        lastUrlSearch = qs ? `?${qs}` : "";
        goto(`/search${lastUrlSearch}`, { replace: true, reset: false });
      }
      const opts: SearchFilterOptions = {
        query: currentQuery,
        mediaType: currentType,
        genreId: currentGenre,
        year: validYear,
        month: currentMonth,
        providerId: currentProvider,
        companyId: currentCompany,
        sort: currentSort,
        period: currentPeriod,
        hdOnly: currentHdOnly,
      };
      fetchToken++;
      lastRequest = { key, opts };
      loadMoreError = "";
      Promise.all(Array.from({ length: pages }, (_, i) => searchOrDiscover(key, opts, i + 1)))
        .then((all) => {
          if (cancelled) return;
          results = dedupeMedia(all.flatMap((res) => res.items));
          hasMore = all[all.length - 1].hasMore;
          pageCount = pages;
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
        label="Sort by"
        selected={sort}
        disabled={!!query.trim()}
        items={SORTS}
        onselect={(v) => (sort = parseSortParam(v))}
      >{SORTS.find((s) => s.value === sort)?.label}</Menu>

      <Menu
        label="Release period"
        selected={period}
        disabled={!!query.trim()}
        items={PERIODS}
        onselect={(v) => {
          period = parsePeriodParam(v);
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
          month = parseMonthParam(v || null);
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
    {#if hasMore}
      <div class="load-more">
        <button type="button" class="btn btn-secondary" onclick={loadMore} disabled={loading || loadingMore}>
          {loadingMore ? "Loading..." : "Load more"}
        </button>
        {#if loadMoreError}<p class="load-more-error" role="alert">{loadMoreError}</p>{/if}
      </div>
    {/if}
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

  .hd-filter {
    font-size: 0.84rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .load-more {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
    margin-top: 2rem;
  }

  .load-more-error {
    color: var(--text-muted);
    font-size: 0.85rem;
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

    .channel-chip {
      min-height: 44px;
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
