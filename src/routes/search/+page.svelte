<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import MediaCard from "#lib/components/MediaCard.svelte";
  import SearchFilters from "#lib/components/SearchFilters.svelte";
  import { appStore } from "#lib/state.svelte";
  import { readCompanyIds } from "#lib/studios";
  import { VALID_REGIONS } from "#lib/upcoming";
  import {
    dedupeMedia,
    searchOrDiscover,
    type PeriodKey,
    type SearchFilterOptions,
    type SortKey,
  } from "#lib/tmdb";
  import type { MediaItem, MediaType } from "#lib/types";

  function parseIntParam(raw: string | null): number | undefined {
    if (!raw) return undefined;
    const n = Number(raw);
    return Number.isInteger(n) && n > 0 ? n : undefined;
  }

  function parseMonthParam(raw: string | null): number | undefined {
    const n = parseIntParam(raw);
    return n && n >= 1 && n <= 12 ? n : undefined;
  }

  function parseTypeParam(raw: string | null): "all" | MediaType {
    return raw === "movie" || raw === "tv" ? raw : "all";
  }

  function parseSortParam(raw: string | null): SortKey {
    return raw === "rating" || raw === "views" ? raw : "popular";
  }

  function parsePeriodParam(raw: string | null): PeriodKey {
    return raw === "week" || raw === "month" || raw === "year" ? raw : "all";
  }

  function parseCountryParam(raw: string | null): string {
    const upper = (raw ?? "").trim().toUpperCase();
    return VALID_REGIONS.has(upper) ? upper : "";
  }

  // Restoring N pages fires N requests (2N for "All"), so cap what the URL can ask for.
  function parsePageParam(raw: string | null): number {
    return Math.min(parseIntParam(raw) ?? 1, 20);
  }

  let query = $state(page.url.searchParams.get("q") ?? "");
  let mediaType = $state<"all" | MediaType>(parseTypeParam(page.url.searchParams.get("type")));
  let genreId = $state<number | undefined>(parseIntParam(page.url.searchParams.get("genre")));
  let country = $state(parseCountryParam(page.url.searchParams.get("country")));
  let year = $state(page.url.searchParams.get("year") ?? "");
  let month = $state<number | undefined>(parseMonthParam(page.url.searchParams.get("month")));
  let providerId = $state<number | undefined>(parseIntParam(page.url.searchParams.get("provider")));
  let companyIds = $state(readCompanyIds(page.url.searchParams));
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
  let lastRequest: { key: string; opts: SearchFilterOptions; signal: AbortSignal } | undefined;

  async function loadMore() {
    if (!lastRequest || loadingMore) return;
    const { key, opts, signal } = lastRequest;
    const next = pageCount + 1;
    loadingMore = true;
    loadMoreError = "";
    try {
      const res = await searchOrDiscover(key, opts, next, signal);
      if (signal.aborted) return;
      results = dedupeMedia([...results, ...res.items]);
      hasMore = res.hasMore;
      pageCount = next;
      const params = new URLSearchParams(page.url.search);
      params.set("page", String(next));
      lastUrlSearch = `?${params}`;
      goto(`/search${lastUrlSearch}`, { replace: true, reset: false });
    } catch (err) {
      if (!signal.aborted) loadMoreError = err instanceof Error ? err.message : "Load failed";
    } finally {
      if (!signal.aborted) loadingMore = false;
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
    country = parseCountryParam(params.get("country"));
    year = params.get("year") ?? "";
    month = parseMonthParam(params.get("month"));
    providerId = parseIntParam(params.get("provider"));
    companyIds = readCompanyIds(params);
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
    const currentCountry = country;
    const currentYear = year.trim();
    const currentMonth = month;
    const currentProvider = providerId;
    const currentCompanies = companyIds;
    const currentSort = sort;
    const currentPeriod = period;
    const currentHdOnly = hdOnly;

    const controller = new AbortController();
    const { signal } = controller;
    loadingMore = false;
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
      if (currentCountry) params.set("country", currentCountry);
      else params.delete("country");
      if (validYear) params.set("year", validYear);
      else params.delete("year");
      if (currentMonth) params.set("month", String(currentMonth));
      else params.delete("month");
      if (currentProvider) params.set("provider", String(currentProvider));
      else params.delete("provider");
      params.delete("company");
      for (const id of currentCompanies) params.append("company", String(id));
      if (!currentProvider) params.delete("channel");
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
        country: currentCountry || undefined,
        year: validYear,
        month: currentMonth,
        providerId: currentProvider,
        companyIds: currentCompanies,
        sort: currentSort,
        period: currentPeriod,
        hdOnly: currentHdOnly,
      };
      lastRequest = { key, opts, signal };
      loadMoreError = "";
      Promise.all(Array.from({ length: pages }, (_, i) => searchOrDiscover(key, opts, i + 1, signal)))
        .then((all) => {
          if (signal.aborted) return;
          results = dedupeMedia(all.flatMap((res) => res.items));
          hasMore = all[all.length - 1].hasMore;
          pageCount = pages;
        })
        .catch((err) => {
          if (signal.aborted) return;
          error = err instanceof Error ? err.message : "Search failed";
        })
        .finally(() => {
          if (!signal.aborted) loading = false;
        });
    }, 240);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });
</script>

<div class="explore-page">
  <SearchFilters
    bind:query
    bind:mediaType
    bind:genreId
    bind:country
    bind:year
    bind:month
    bind:sort
    bind:period
    bind:hdOnly
    bind:companyIds
    hasChannel={Boolean(providerId)}
    {channelName}
    onClearChannel={() => {
      providerId = undefined;
      channelName = "";
    }}
  />

  {#if error}
    <div class="empty-state">
      <h3>Search unavailable</h3>
      <p>{error}</p>
    </div>
  {:else if loading && results.length === 0}
    <p class="status" role="status" aria-live="polite">Searching...</p>
  {:else if results.length === 0}
    <div class="empty-state">
      <h3>{hasMore ? "No matches on these pages" : "No matching titles"}</h3>
      <p>{hasMore ? "Load more titles or adjust your filters." : "Try a different search term or clear one of your filters."}</p>
    </div>
  {:else}
    <div class="grid" aria-busy={loading}>
      {#each results as item (`${item.mediaType}-${item.id}`)}
        <MediaCard {item} />
      {/each}
    </div>
  {/if}
  {#if hasMore && !error}
    <div class="load-more">
      <button type="button" class="btn btn-secondary" onclick={loadMore} disabled={loading || loadingMore}>
        {loadingMore ? "Loading..." : "Load more"}
      </button>
      {#if loadMoreError}<p class="load-more-error" role="alert">{loadMoreError}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .explore-page { padding: 1.4rem var(--rail-pad) 2rem; }

  .load-more {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
    margin-top: 2rem;
  }

  .load-more-error { color: var(--text-muted); font-size: 0.85rem; }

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

  .grid[aria-busy="true"] {
    opacity: 0.5;
    transition: opacity 160ms ease 300ms;
  }

  @media (max-width: 1180px) { .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  @media (max-width: 880px) { .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @media (max-width: 600px) {
    .explore-page { padding: 1rem var(--rail-pad) 1.5rem; }
    .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>
