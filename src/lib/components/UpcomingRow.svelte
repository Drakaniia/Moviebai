<script lang="ts">
  import TrailerModal from "./TrailerModal.svelte";
  import UpcomingCard from "./UpcomingCard.svelte";
  import { appStore } from "#lib/state.svelte";
  import type { MediaItem } from "#lib/types";
  import type { UpcomingItem } from "#lib/upcoming";

  let {
    title = "Coming Soon",
    items,
  }: {
    title?: string;
    items: UpcomingItem[];
  } = $props();

  let scroller = $state<HTMLDivElement | null>(null);
  let activeTrailer = $state<MediaItem | null>(null);
  const tvMode = $derived(appStore.tvMode);

  function nudge(direction: -1 | 1) {
    if (!scroller) return;
    scroller.scrollBy({
      left: direction * Math.max(300, scroller.clientWidth * 0.8),
      behavior: tvMode ? "instant" : "smooth",
    });
  }
</script>

{#if items.length > 0}
  <div class="of-browse-rail">
    <div class="of-browse-rail__head">
      <div class="head-left">
        <h2 class="of-browse-rail__title">{title}</h2>
        <a href="/upcoming" class="view-all">View All ›</a>
      </div>

      {#if !tvMode}
        <div class="of-browse-rail__arrows">
          <button type="button" class="of-browse-rail__arrow" aria-label="Scroll {title} left" onclick={() => nudge(-1)}>‹</button>
          <button type="button" class="of-browse-rail__arrow" aria-label="Scroll {title} right" onclick={() => nudge(1)}>›</button>
        </div>
      {/if}
    </div>

    <div class="of-browse-rail__viewport" bind:this={scroller}>
      {#each items as item, idx (`${item.mediaType}-${item.id}-${idx}`)}
        <UpcomingCard {item} onTrailer={(it) => (activeTrailer = it)} />
      {/each}
    </div>
  </div>

  <TrailerModal bind:item={activeTrailer} />
{/if}

<style>
  .of-browse-rail {
    margin-top: 2rem;
  }

  .of-browse-rail__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.75rem;
    min-height: 28px;
  }

  .head-left {
    display: flex;
    align-items: baseline;
    gap: 0.85rem;
  }

  .of-browse-rail__title {
    margin: 0;
    color: var(--text);
    font-size: 13px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0.105em;
    text-transform: uppercase;
  }

  .view-all {
    font-size: 0.74rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--cyan);
  }

  .view-all:hover {
    text-decoration: underline;
  }

  .of-browse-rail__arrows {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .of-browse-rail__arrow {
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    background: var(--bg-elevated);
    color: var(--text-secondary);
    font-size: 1.1rem;
    line-height: 1;
    display: grid;
    place-items: center;
  }

  .of-browse-rail__arrow:hover {
    color: var(--text);
    border-color: var(--cyan);
    background: rgba(91, 124, 255, 0.2);
  }

  .of-browse-rail__viewport {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: calc((100% - 40px) / 5);
    gap: 10px;
    overflow-x: auto;
    scroll-snap-type: x proximity;
    scrollbar-width: none;
  }

  .of-browse-rail__viewport::-webkit-scrollbar {
    display: none;
  }

  @media (max-width: 1180px) {
    .of-browse-rail__viewport { grid-auto-columns: calc((100% - 30px) / 4); }
  }
  @media (max-width: 880px) {
    .of-browse-rail__viewport { grid-auto-columns: calc((100% - 20px) / 3); }
  }
  @media (max-width: 600px) {
    .of-browse-rail__arrows { display: none; }
    .of-browse-rail__viewport { grid-auto-columns: calc((100% - 10px) / 2); }
  }
</style>
