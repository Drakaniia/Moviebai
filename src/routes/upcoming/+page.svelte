<script lang="ts">
  import TrailerModal from "#lib/components/TrailerModal.svelte";
  import UpcomingCard from "#lib/components/UpcomingCard.svelte";
  import Menu from "#lib/components/ui/Menu.svelte";
  import Segmented from "#lib/components/ui/Segmented.svelte";
  import { toasts } from "#lib/components/ui/toast.svelte";
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { appStore } from "#lib/state.svelte";
  import { fetchUpcomingCatalog } from "#lib/tmdb";
  import type { MediaItem } from "#lib/types";
  import {
    countdownLabel,
    filterUpcomingItems,
    formatReleaseDate,
    groupUpcomingByDate,
    nextSeasonInfo,
    REGION_OPTIONS,
    regionLabel,
    releaseKindLabel,
    toReminder,
    type UpcomingItem,
    type UpcomingKindFilter,
    type UpcomingViewMode,
    type UpcomingWindow,
  } from "#lib/upcoming";

  let now = $state(new Date());
  let windowFilter = $state<UpcomingWindow>("month");
  let kindFilter = $state<UpcomingKindFilter>("all");
  let viewMode = $state<UpcomingViewMode>("grid");
  let items = $state<UpcomingItem[]>([]);
  let loading = $state(true);
  let error = $state("");
  let activeTrailer = $state<MediaItem | null>(null);

  const seasonLabel = $derived(nextSeasonInfo(now).label);
  const region = $derived(appStore.region);
  const filtered = $derived(filterUpcomingItems(items, { window: windowFilter, kind: kindFilter }, now));
  const grouped = $derived(groupUpcomingByDate(filtered, now));
  const monthSections = $derived.by(() => {
    const out: Array<{ monthLabel: string; groups: typeof grouped }> = [];
    for (const g of grouped) {
      const prev = out[out.length - 1];
      if (prev && prev.monthLabel === g.monthLabel) prev.groups.push(g);
      else out.push({ monthLabel: g.monthLabel, groups: [g] });
    }
    return out;
  });

  $effect(() => {
    const id = setInterval(() => (now = new Date()), 60_000);
    return () => clearInterval(id);
  });

  $effect(() => {
    const apiKey = appStore.apiKey;
    const currentRegion = region;
    const win = windowFilter;
    let cancelled = false;
    loading = true;
    error = "";

    fetchUpcomingCatalog(apiKey, { region: currentRegion, window: win })
      .then((list) => {
        if (!cancelled) items = list;
      })
      .catch((err) => {
        if (!cancelled) error = err instanceof Error ? err.message : "Failed to load upcoming releases";
      })
      .finally(() => {
        if (!cancelled) loading = false;
      });

    return () => {
      cancelled = true;
    };
  });

  function setRegion(next: string) {
    appStore.updateSettings({ ...appStore.settings, region: next });
    toasts.show(`Cinema region set to ${regionLabel(next)}`, "info", 2400);
  }

  function toggleRemind(item: UpcomingItem) {
    const added = appStore.toggleReminder(toReminder(item));
    if (added && !appStore.isInWatchlist(item.id, item.mediaType)) {
      appStore.toggleWatchlist(item);
    }
    toasts.show(added ? `Reminder set for ${item.title}` : `Reminder removed for ${item.title}`, "info", 2600);
  }
</script>

<div class="upcoming-page">
  <header class="upcoming-head">
    <div>
      <h1>Upcoming</h1>
      <p class="subtitle">
        Cinema releases, streaming premieres, and countdowns for {regionLabel(region)}.
      </p>
    </div>

    <Menu
      label="Cinema region"
      align="end"
      selected={region}
      items={REGION_OPTIONS.map((r) => ({ label: r.name, value: r.code, hint: r.code }))}
      onselect={setRegion}
    >
      {regionLabel(region)} ({region})
    </Menu>
  </header>

  <div class="controls">
    <div class="control-group">
      <Segmented
        label="Timeframe"
        bind:value={windowFilter}
        options={[
          { label: "This Week", value: "week" },
          { label: "This Month", value: "month" },
          { label: seasonLabel, value: "season" },
          { label: "All", value: "all" },
        ]}
      />
    </div>

    <div class="control-group">
      <Segmented
        label="Release type"
        bind:value={kindFilter}
        options={[
          { label: "All", value: "all" },
          { label: "In Cinemas Soon", value: "cinema" },
          { label: "Digital & Streaming", value: "digital" },
        ]}
      />
    </div>

    <div class="control-group">
      <Segmented
        label="Layout"
        bind:value={viewMode}
        options={[
          { label: "Cards", value: "grid" },
          { label: "Calendar", value: "calendar" },
          { label: "Schedule", value: "schedule" },
        ]}
      />
    </div>
  </div>

  {#if loading && items.length === 0}
    <div class="empty-state" role="status">Loading upcoming releases...</div>
  {:else if error}
    <div class="empty-state" role="alert">
      <h2>Could not load upcoming releases</h2>
      <p>{error}</p>
    </div>
  {:else if filtered.length === 0}
    <div class="empty-state">
      <h2>Nothing scheduled in this filter</h2>
      <p>Try widening the timeframe or switching release type or region.</p>
    </div>
  {:else if viewMode === "grid"}
    <div class="card-grid">
      {#each filtered as item (`${item.mediaType}-${item.id}`)}
        <UpcomingCard {item} {now} onTrailer={(it) => (activeTrailer = it)} />
      {/each}
    </div>
  {:else if viewMode === "calendar"}
    <div class="calendar-months">
      {#each monthSections as section (section.monthLabel)}
        <section class="month-block">
          <h2 class="month-title">{section.monthLabel}</h2>
          <div class="date-groups">
            {#each section.groups as group (group.dateKey)}
              <div class="date-group">
                <div class="date-head">
                  <span class="date-label">{group.label}</span>
                  <span class="date-count">{group.items.length}</span>
                </div>
                <div class="card-grid">
                  {#each group.items as item (`${group.dateKey}-${item.mediaType}-${item.id}`)}
                    <UpcomingCard {item} {now} onTrailer={(it) => (activeTrailer = it)} />
                  {/each}
                </div>
              </div>
            {/each}
          </div>
        </section>
      {/each}
    </div>
  {:else}
    <ul class="row-list schedule-list">
      {#each filtered as item (`${item.mediaType}-${item.id}`)}
        {@const poster = mediaImageUrl(item.posterPath || item.backdropPath, "w185", "w185", false, 185)}
        {@const reminded = appStore.isReminded(item.id, item.mediaType)}
        <li class="schedule-row">
          <a href="/watch?type={item.mediaType}&id={item.id}" class="schedule-main">
            {#if poster}
              <img src={poster} alt="" width="48" height="72" loading="lazy" class="schedule-poster" />
            {:else}
              <div class="schedule-poster schedule-poster--empty"></div>
            {/if}
            <div class="schedule-copy">
              <strong>{item.title}</strong>
              <div class="schedule-meta">
                <span class="kind-pill" class:is-cinema={item.releaseKind === "cinema"}>{releaseKindLabel(item.releaseKind)}</span>
                <span>{formatReleaseDate(item.releaseDate, now)}</span>
              </div>
            </div>
          </a>

          <div class="schedule-right">
            <span class="countdown-pill">{countdownLabel(item, now)}</span>
            <button type="button" class="btn btn-secondary btn-sm" onclick={() => (activeTrailer = item)}>
              Trailer
            </button>
            <button
              type="button"
              class="btn btn-sm {reminded ? 'btn-primary' : 'btn-secondary'}"
              aria-pressed={reminded}
              onclick={() => toggleRemind(item)}
            >
              {reminded ? "Reminded" : "Remind"}
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<TrailerModal bind:item={activeTrailer} />

<style>
  .upcoming-page {
    max-width: var(--max-width);
    margin: 0 auto;
    padding: 1.75rem var(--rail-pad) 3rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .upcoming-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
  }

  h1 {
    margin: 0;
    font-family: Georgia, "Times New Roman", serif;
    font-size: clamp(1.75rem, 3vw, 2.2rem);
    font-weight: 500;
  }

  .subtitle {
    margin: 0.3rem 0 0;
    font-size: 0.9rem;
    color: var(--text-muted);
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
  }

  .control-group {
    overflow-x: auto;
    max-width: 100%;
    scrollbar-width: none;
  }

  .card-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 10px;
  }

  .calendar-months {
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }

  .month-title {
    margin: 0 0 1rem;
    font-size: 1.15rem;
    color: var(--text);
    padding-bottom: 0.45rem;
    border-bottom: 1px solid var(--border);
  }

  .date-groups {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .date-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.55rem;
  }

  .date-label {
    font-size: 0.85rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--cyan);
  }

  .date-count {
    font-size: 0.72rem;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--fill);
    color: var(--text-muted);
  }

  .schedule-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .schedule-main {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    min-width: 0;
    flex: 1 1 240px;
  }

  .schedule-poster {
    width: 48px;
    height: 72px;
    border-radius: 6px;
    object-fit: cover;
    flex-shrink: 0;
    background: var(--bg-card);
  }

  .schedule-copy {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .schedule-copy strong {
    font-size: 0.96rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .schedule-meta {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    font-size: 0.8rem;
    color: var(--text-muted);
  }

  .kind-pill,
  .countdown-pill {
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 0.72rem;
    font-weight: 700;
  }

  .kind-pill {
    background: rgba(91, 124, 255, 0.22);
    color: var(--accent-hover);
  }

  .kind-pill.is-cinema {
    background: rgba(245, 158, 11, 0.22);
    color: #fbbf24;
  }

  .countdown-pill {
    background: rgba(0, 207, 255, 0.14);
    border: 1px solid rgba(0, 207, 255, 0.4);
    color: var(--cyan);
    font-variant-numeric: tabular-nums;
  }

  .schedule-right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  @media (max-width: 1180px) {
    .card-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
  @media (max-width: 880px) {
    .card-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
  @media (max-width: 600px) {
    .card-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>
