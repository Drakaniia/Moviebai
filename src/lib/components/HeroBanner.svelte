<script lang="ts">
  import { untrack } from "svelte";
  import HeroSlide from "#lib/components/HeroSlide.svelte";
  import { HeroTrailerController } from "#lib/components/hero-trailer.svelte";
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { appStore } from "#lib/state.svelte";
  import { fetchTrailerKey } from "#lib/tmdb";
  import type { MediaItem } from "#lib/types";

  let {
    items,
    tvItems = [],
  }: {
    items: MediaItem[];
    tvItems?: MediaItem[];
  } = $props();

  let kind = $state<"movie" | "tv">("movie");
  let index = $state(0);
  let leavingIndex = $state(-1);
  let slideDir = $state<1 | -1>(1);
  let thumbsReady = $state(false);
  let leaveTimer: ReturnType<typeof setTimeout> | null = null;
  let trailerKeys = $state<Record<string, string | null>>({});
  let lastApiKey = "";
  const trailer = new HeroTrailerController();

  const activeList = $derived.by(() => {
    if (kind === "tv" && tvItems.length > 0) return tvItems.slice(0, 10);
    return items.slice(0, 10);
  });

  const tvMode = $derived(appStore.tvMode);
  const activeItem = $derived(activeList[index] ?? null);
  const autoplayTrailers = $derived(!tvMode && appStore.settings.autoplayTrailers !== false);
  const activeTrailerKey = $derived(
    activeItem && autoplayTrailers ? (trailerKeys[`${activeItem.mediaType}-${activeItem.id}`] ?? null) : null,
  );

  $effect(() => (tvMode ? undefined : trailer.listen()));

  function goTo(nextIndex: number, dir?: 1 | -1) {
    if (nextIndex === index || nextIndex < 0 || nextIndex >= activeList.length) return;
    if (tvMode) {
      index = nextIndex;
      leavingIndex = -1;
      return;
    }
    slideDir = dir ?? (nextIndex > index ? 1 : -1);
    leavingIndex = index;
    index = nextIndex;
    trailer.reset();
    if (leaveTimer) clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      leavingIndex = -1;
    }, 660);
  }

  function switchKind(next: "movie" | "tv") {
    if (next === "tv" && tvItems.length === 0) return;
    kind = next;
    index = 0;
    leavingIndex = -1;
    trailer.reset();
  }

  $effect(() => {
    const raf = requestAnimationFrame(() => {
      thumbsReady = true;
    });
    return () => {
      cancelAnimationFrame(raf);
      if (leaveTimer) clearTimeout(leaveTimer);
    };
  });

  $effect(() => {
    if (index >= activeList.length) {
      index = 0;
      leavingIndex = -1;
      trailer.loaded = false;
    }
  });

  $effect(() => {
    const key = appStore.apiKey;
    const list = activeList;
    if (key !== lastApiKey) {
      lastApiKey = key;
      trailerKeys = {};
    }
    if (!key.trim() || list.length === 0 || !autoplayTrailers) return;

    const known = untrack(() => trailerKeys);
    const missing = list.filter(
      (item) => !Object.prototype.hasOwnProperty.call(known, `${item.mediaType}-${item.id}`),
    );
    if (missing.length === 0) return;

    let cancelled = false;
    Promise.all(
      missing.map(async (item) => {
        const cacheKey = `${item.mediaType}-${item.id}`;
        try {
          const trailerKey = await fetchTrailerKey(key, item.mediaType, item.id);
          return [cacheKey, trailerKey] as const;
        } catch {
          return [cacheKey, null] as const;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      trailerKeys = { ...untrack(() => trailerKeys), ...Object.fromEntries(entries) };
    });

    return () => {
      cancelled = true;
    };
  });
</script>

{#if activeList.length > 0}
  <section
    class="of-home-hero"
    class:is-thumbs-ready={thumbsReady}
    aria-label="Featured showcase"
  >
    <div class="of-home-hero__stage">
      {#if tvMode && activeItem}
        {#key `tv-${activeItem.mediaType}-${activeItem.id}`}
          <HeroSlide
            item={activeItem}
            idx={index}
            isActive={true}
            isEntering={false}
            isLeaving={false}
            isDirPrev={false}
            trailerKey={null}
            {trailer}
          />
        {/key}
      {:else}
        {#each activeList as item, idx (`${kind}-${item.mediaType}-${item.id}`)}
          <HeroSlide
            {item}
            {idx}
            isActive={idx === index}
            isEntering={idx === index && leavingIndex !== -1}
            isLeaving={idx === leavingIndex}
            isDirPrev={slideDir === -1}
            trailerKey={idx === index ? activeTrailerKey : null}
            {trailer}
          />
        {/each}
      {/if}
    </div>

    {#if activeList.length > 1}
      <div class="of-home-hero__thumbs" role="tablist" aria-label="Featured posters">
        {#each activeList as item, idx (`thumb-${kind}-${item.id}`)}
          {@const thumbUrl = mediaImageUrl(item.posterPath || item.backdropPath, "w342", "w185", tvMode, 128)}
          <button
            type="button"
            role="tab"
            class="of-home-hero__thumb"
            class:is-active={idx === index}
            aria-selected={idx === index}
            aria-label="Show {item.title}"
            style={!tvMode && thumbUrl ? `background-image: url("${thumbUrl}")` : ""}
            onclick={() => goTo(idx)}
          >
            {#if tvMode && thumbUrl}
              <img src={thumbUrl} alt="" width="64" height="96" loading="lazy" decoding="async" class="thumb-img" />
            {:else if !thumbUrl}
              <span class="thumb-fallback">{item.title.slice(0, 2)}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/if}

    {#if !tvMode}
      <div class="of-home-hero__kind-switch" role="tablist" aria-label="Showcase category">
        <button
          type="button"
          role="tab"
          class="of-home-hero__kind"
          class:is-active={kind === "movie"}
          aria-selected={kind === "movie"}
          onclick={() => switchKind("movie")}
        >
          MOVIES
        </button>
        <button
          type="button"
          role="tab"
          class="of-home-hero__kind"
          class:is-active={kind === "tv"}
          class:is-disabled={tvItems.length === 0}
          disabled={tvItems.length === 0}
          aria-selected={kind === "tv"}
          onclick={() => switchKind("tv")}
        >
          TV SHOWS
        </button>
      </div>
    {/if}

    {#if !tvMode && activeTrailerKey}
      <button
        type="button"
        class="of-home-hero__mute"
        aria-label={trailer.muted ? "Unmute trailer" : "Mute trailer"}
        aria-pressed={!trailer.muted}
        title={trailer.muted ? "Unmute trailer" : "Mute trailer"}
        onclick={trailer.toggleMute}
      >
        {#if trailer.muted}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M11 5 6 9H2v6h4l5 4V5Z" />
            <path d="m22 9-6 6M16 9l6 6" />
          </svg>
        {:else}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M11 5 6 9H2v6h4l5 4V5Z" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          </svg>
        {/if}
      </button>
    {/if}
  </section>
{/if}

<style>
  .of-home-hero {
    position: relative;
    width: 100%;
    min-height: clamp(640px, 96vh, 918px);
    isolation: isolate;
    overflow: hidden;
    background: #070b16;
  }

  .of-home-hero::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 48%;
    z-index: 6;
    pointer-events: none;
    background: linear-gradient(
      180deg,
      rgba(11, 15, 26, 0) 0%,
      rgba(11, 15, 26, 0.08) 32%,
      rgba(11, 15, 26, 0.36) 62%,
      rgba(11, 15, 26, 0.78) 84%,
      var(--bg) 100%
    );
  }

  .of-home-hero__stage {
    position: relative;
    width: 100%;
    min-height: inherit;
  }

  .of-home-hero__mute {
    position: absolute;
    top: calc(var(--nav-height) + env(safe-area-inset-top, 0px) + 18px);
    right: clamp(20px, 3vw, 40px);
    z-index: 10;
    width: 44px;
    height: 44px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.24);
    background: rgba(5, 8, 17, 0.72);
    color: rgba(255, 255, 255, 0.9);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background-color 180ms ease, border-color 180ms ease, color 180ms ease;
  }

  .of-home-hero__mute:hover {
    color: #ffffff;
    background: rgba(5, 8, 17, 0.8);
    border-color: rgba(0, 207, 255, 0.65);
  }

  .of-home-hero__thumbs {
    position: absolute;
    left: 50%;
    bottom: 118px;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    max-width: min(92vw, 1040px);
    padding: 8px 4px;
    opacity: 0;
    transform: translateX(-50%) translate3d(0, 10px, 0);
    transition:
      opacity 560ms cubic-bezier(0.16, 1, 0.3, 1),
      transform 560ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  .of-home-hero.is-thumbs-ready .of-home-hero__thumbs {
    opacity: 1;
    transform: translateX(-50%) translate3d(0, 0, 0);
  }

  .of-home-hero__thumb {
    position: relative;
    width: 64px;
    height: 96px;
    flex: 0 0 64px;
    padding: 0;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 8px;
    background-color: rgba(255, 255, 255, 0.067);
    background-position: center;
    background-size: cover;
    opacity: 0.56;
    transform: translateY(0) scale(1);
    transition: opacity 340ms ease, transform 200ms ease, border-color 200ms ease, box-shadow 200ms ease;
  }

  .of-home-hero__thumb::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(5, 8, 17, 0.04), rgba(5, 8, 17, 0.34));
    pointer-events: none;
  }

  .of-home-hero__thumb:hover,
  .of-home-hero__thumb:focus-visible {
    opacity: 0.88;
    border-color: rgba(255, 255, 255, 0.42);
    transform: translateY(-2px) scale(1.015);
  }

  .of-home-hero__thumb.is-active {
    opacity: 1;
    border-color: rgba(0, 207, 255, 0.92);
    box-shadow: 0 0 0 2px rgba(0, 207, 255, 0.26), 0 0 30px rgba(0, 207, 255, 0.46), 0 22px 60px rgba(0, 0, 0, 0.42);
    transform: translateY(-4px) scale(1.035);
  }

  .thumb-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .thumb-fallback {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    color: rgba(255, 255, 255, 0.7);
    font-weight: 700;
    font-size: 0.8rem;
  }

  .of-home-hero__kind-switch {
    position: absolute;
    left: 50%;
    bottom: 72px;
    z-index: 10;
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: 32px;
  }

  .of-home-hero__kind {
    position: relative;
    border: 0;
    padding: 4px 0 6px;
    background: transparent;
    color: rgba(255, 255, 255, 0.74);
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    transition: color 160ms ease, opacity 160ms ease;
  }

  .of-home-hero__kind:hover:not(:disabled) { color: rgba(255, 255, 255, 0.88); }
  .of-home-hero__kind.is-active { color: rgba(255, 255, 255, 0.92); }

  .of-home-hero__kind::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 1px;
    background: rgba(255, 255, 255, 0.86);
    transform: scaleX(0);
    transition: transform 200ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }

  .of-home-hero__kind.is-active::after { transform: scaleX(1); }
  .of-home-hero__kind.is-disabled { opacity: 0.3; cursor: not-allowed; }

  @media (max-width: 900px) {
    .of-home-hero__thumbs {
      overflow-x: auto;
      justify-content: flex-start;
      scrollbar-width: none;
      bottom: 98px;
    }

    .of-home-hero__thumbs::-webkit-scrollbar { display: none; }

    .of-home-hero__thumb {
      width: 52px;
      height: 78px;
      flex-basis: 52px;
    }

    .of-home-hero__kind-switch { bottom: 54px; }
  }

  @media (max-width: 720px) {
    .of-home-hero { min-height: clamp(560px, 80dvh, 660px); }

    .of-home-hero__thumbs {
      max-width: calc(100vw - 24px);
      bottom: 82px;
      gap: 8px;
      padding: 6px 4px;
    }

    .of-home-hero__kind-switch {
      bottom: 44px;
      gap: 24px;
    }

    .of-home-hero__kind {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
