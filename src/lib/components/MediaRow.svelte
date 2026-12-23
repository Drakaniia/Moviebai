<script lang="ts">
  import MediaCard from "./MediaCard.svelte";
  import { appStore } from "#lib/state.svelte";
  import type { MediaItem } from "#lib/types";

  let {
    title,
    items,
    ranked = false,
  }: {
    title: string;
    items: MediaItem[];
    ranked?: boolean;
  } = $props();

  let scroller = $state<HTMLDivElement | null>(null);
  const tvMode = $derived(appStore.tvMode);
  const chars = $derived(tvMode ? [] : Array.from(title));
  const twoRow = $derived(items.length >= 6);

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
      {#if tvMode}
        <h2 class="of-browse-rail__title">{title}</h2>
      {:else}
        <h2 class="of-browse-rail__title" aria-label={title}>
          {#each chars as ch, i (i)}
            <span class="of-browse-rail__title-char" style="--i: {i}" aria-hidden="true">
              {ch === " " ? "\u00A0" : ch}
            </span>
          {/each}
        </h2>

        <div class="of-browse-rail__arrows">
          <button
            type="button"
            class="of-browse-rail__arrow of-browse-rail__arrow--prev"
            aria-label="Scroll {title} left"
            onclick={() => nudge(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            class="of-browse-rail__arrow of-browse-rail__arrow--next"
            aria-label="Scroll {title} right"
            onclick={() => nudge(1)}
          >
            ›
          </button>
        </div>
      {/if}
    </div>

    <div
      class="of-browse-rail__viewport"
      class:is-two-row={twoRow}
      bind:this={scroller}
    >
      {#each items as item, idx (`${item.mediaType}-${item.id}-${idx}`)}
        <MediaCard {item} rank={ranked ? idx + 1 : 0} />
      {/each}
    </div>
  </div>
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

  .of-browse-rail__title {
    margin: 0;
    color: var(--text);
    font-size: 13px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0.105em;
    text-transform: uppercase;
    user-select: none;
  }

  /* Per-character spring wave — exact OnlyFlix 420ms cubic-bezier(.2,.92,.24,1.16) + 26ms stagger */
  .of-browse-rail__title-char {
    display: inline-block;
    transform: translateY(0) scale(1);
    transform-origin: center bottom;
    transition: transform 420ms cubic-bezier(0.2, 0.92, 0.24, 1.16);
    transition-delay: calc(var(--i, 0) * 26ms);
  }

  .of-browse-rail:hover .of-browse-rail__title-char {
    transform: translateY(-3px) scale(1.08);
  }

  .of-browse-rail__title:hover .of-browse-rail__title-char {
    transform: translateY(-4px) scale(1.16);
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
    transition: color 160ms ease, border-color 160ms ease, background-color 160ms ease;
  }

  .of-browse-rail__arrow:hover {
    color: var(--text);
    border-color: var(--cyan);
    background: rgba(91, 124, 255, 0.2);
  }

  /* 5-column horizontal 2-row grid matching OnlyFlix (gap 10px) */
  .of-browse-rail__viewport {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: calc((100% - 40px) / 5);
    gap: 10px;
    overflow-x: auto;
    scroll-snap-type: x proximity;
    scrollbar-width: none;
  }

  .of-browse-rail__viewport.is-two-row {
    grid-template-rows: repeat(2, auto);
  }

  .of-browse-rail__viewport::-webkit-scrollbar {
    display: none;
  }

  @media (max-width: 1180px) {
    .of-browse-rail__viewport {
      grid-auto-columns: calc((100% - 30px) / 4);
    }
  }

  @media (max-width: 880px) {
    .of-browse-rail__viewport {
      grid-auto-columns: calc((100% - 20px) / 3);
    }
  }

  @media (max-width: 600px) {
    .of-browse-rail__arrows {
      display: none;
    }

    .of-browse-rail__viewport {
      grid-auto-columns: calc((100% - 10px) / 2);
    }
  }
</style>
