<script lang="ts">
  import { untrack } from "svelte";
  import QualityBadge from "#lib/components/QualityBadge.svelte";
  import { appStore } from "#lib/state.svelte";
  import { fetchTrailerKey, genreNames, tmdbImage } from "#lib/tmdb";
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
  let revealTimer: ReturnType<typeof setTimeout> | null = null;
  let fadeRaf: number | null = null;
  let currentVolume = 0;
  let trailerKeys = $state<Record<string, string | null>>({});
  let muted = $state(false);
  let trailerLoaded = $state(false);
  let trailerIframe = $state<HTMLIFrameElement | null>(null);
  let lastApiKey = "";

  const activeList = $derived.by(() => {
    if (kind === "tv" && tvItems.length > 0) return tvItems.slice(0, 10);
    return items.slice(0, 10);
  });

  const activeItem = $derived(activeList[index] ?? null);
  const activeTrailerKey = $derived(
    activeItem ? (trailerKeys[`${activeItem.mediaType}-${activeItem.id}`] ?? null) : null,
  );

  function cancelFade() {
    if (fadeRaf !== null) {
      cancelAnimationFrame(fadeRaf);
      fadeRaf = null;
    }
  }

  function resetTrailerReveal() {
    cancelFade();
    currentVolume = 0;
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
    trailerLoaded = false;
  }

  function postPlayerCommand(
    func: "mute" | "unMute" | "playVideo" | "seekTo" | "setVolume",
    args: unknown[] = [],
  ) {
    trailerIframe?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "*",
    );
  }

  function fadeVolume(to: number, durationMs: number, onDone?: () => void) {
    cancelFade();
    const from = currentVolume;
    if (durationMs <= 0 || from === to) {
      currentVolume = to;
      postPlayerCommand("setVolume", [Math.round(to)]);
      onDone?.();
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      currentVolume = from + (to - from) * t;
      postPlayerCommand("setVolume", [Math.round(currentVolume)]);
      if (t < 1) {
        fadeRaf = requestAnimationFrame(tick);
      } else {
        fadeRaf = null;
        onDone?.();
      }
    };
    fadeRaf = requestAnimationFrame(tick);
  }

  function handleTrailerLoad() {
    trailerIframe?.contentWindow?.postMessage(JSON.stringify({ event: "listening" }), "*");
    currentVolume = 0;
    postPlayerCommand("setVolume", [0]);
  }

  function toggleMute() {
    muted = !muted;
    if (!muted) {
      postPlayerCommand("setVolume", [Math.round(currentVolume)]);
      postPlayerCommand("unMute");
      fadeVolume(100, 350);
    } else {
      fadeVolume(0, 250, () => {
        if (muted) postPlayerCommand("mute");
      });
    }
  }

  $effect(() => {
    function onMessage(event: MessageEvent) {
      if (!trailerIframe || event.source !== trailerIframe.contentWindow) return;
      if (typeof event.data !== "string") return;
      try {
        const msg = JSON.parse(event.data) as {
          event?: string;
          info?: number | { playerState?: number };
        };
        const state =
          typeof msg.info === "number"
            ? msg.info
            : typeof msg.info?.playerState === "number"
              ? msg.info.playerState
              : null;
        if (state === 1) {
          if (!trailerLoaded && !revealTimer) {
            revealTimer = setTimeout(() => {
              revealTimer = null;
              trailerLoaded = true;
              if (!muted) {
                postPlayerCommand("setVolume", [0]);
                postPlayerCommand("unMute");
                fadeVolume(100, 600);
              }
            }, 2000);
          }
        } else if (state === 2 || state === 3) {
          resetTrailerReveal();
        } else if (state === 0) {
          postPlayerCommand("seekTo", [0, true]);
          postPlayerCommand("playVideo");
        }
      } catch {}
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      cancelFade();
      if (revealTimer) clearTimeout(revealTimer);
    };
  });

  function goTo(nextIndex: number, dir?: 1 | -1) {
    if (nextIndex === index || nextIndex < 0 || nextIndex >= activeList.length) return;
    slideDir = dir ?? (nextIndex > index ? 1 : -1);
    leavingIndex = index;
    index = nextIndex;
    resetTrailerReveal();
    if (leaveTimer) clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      leavingIndex = -1;
    }, 660);
  }

  function ratingTier(score: number): string {
    if (score >= 7.5) return "excellent";
    if (score >= 6.5) return "good";
    if (score >= 5.5) return "ok";
    if (score >= 4.0) return "low";
    if (score > 0) return "weak";
    return "empty";
  }

  function switchKind(next: "movie" | "tv") {
    if (next === "tv" && tvItems.length === 0) return;
    kind = next;
    index = 0;
    leavingIndex = -1;
    resetTrailerReveal();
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
      trailerLoaded = false;
    }
  });

  $effect(() => {
    const key = appStore.apiKey;
    const list = activeList;
    if (key !== lastApiKey) {
      lastApiKey = key;
      trailerKeys = {};
    }
    if (!key.trim() || list.length === 0) return;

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
      {#each activeList as item, idx (`${kind}-${item.mediaType}-${item.id}`)}
        {@const bgUrl = tmdbImage(item.backdropPath || item.posterPath, "w1280")}
        {@const genres = genreNames(item.genreIds, 3)}
        {@const score = item.voteAverage}
        {@const saved = appStore.isInWatchlist(item.id, item.mediaType)}
        <article
          class="of-home-hero__slide"
          class:is-active={idx === index}
          class:of-slide-entering={idx === index && leavingIndex !== -1}
          class:of-slide-leaving={idx === leavingIndex}
          class:is-dir-prev={slideDir === -1}
          aria-hidden={idx !== index}
        >
          {#if bgUrl}
            <img
              src={bgUrl}
              alt=""
              width="1280"
              height="720"
              class="of-home-hero__bg"
              fetchpriority={idx === 0 ? "high" : undefined}
              loading={idx === 0 ? undefined : "lazy"}
            />
          {/if}
          {#if idx === index && activeTrailerKey}
            <div class="of-home-hero__trailer" class:is-loaded={trailerLoaded} aria-hidden="true">
              {#key `${item.mediaType}-${item.id}-${activeTrailerKey}`}
                <iframe
                  bind:this={trailerIframe}
                  class="of-home-hero__trailer-frame"
                  src="https://www.youtube-nocookie.com/embed/{activeTrailerKey}?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&enablejsapi=1"
                  title="{item.title} Trailer"
                  allow="autoplay; encrypted-media; picture-in-picture"
                  tabindex="-1"
                  onload={handleTrailerLoad}
                ></iframe>
              {/key}
            </div>
          {/if}

          <div class="of-home-hero__shade"></div>

          <div class="of-home-hero__content">
            <a
              href="/watch?type={item.mediaType}&id={item.id}"
              class="of-home-hero__title-link of-home-hero__title-link--text"
              tabindex={idx === index ? 0 : -1}
            >
              <h1 class="of-home-hero__title">{item.title}</h1>
            </a>

            <div class="of-home-hero__meta">
              <span
                class="of-home-hero__rating of-home-hero__rating--{ratingTier(score)}"
                style="--of-rating-progress: {Math.max(0, Math.min(100, Math.round(score * 10)))}%"
                aria-label="Rating {score > 0 ? score.toFixed(1) : 'N/A'}"
              >
                <span class="of-home-hero__rating-core">
                  {score > 0 ? score.toFixed(1) : "N/A"}
                </span>
              </span>

              {#if item.releaseDate}
                <span class="meta-dot">·</span>
                <span class="of-home-hero__year">{item.releaseDate.slice(0, 4)}</span>
              {/if}

              <span class="meta-dot">·</span>
              <span class="of-home-hero__runtime">
                {item.mediaType === "tv" ? "TV Series" : "Feature Film"}
              </span>

              {#if genres.length > 0}
                <span class="meta-dot">·</span>
                <span class="of-home-hero__genres">{genres.join(", ")}</span>
              {/if}
            </div>

            <div class="of-home-hero__actions">
              <a
                href="/watch?type={item.mediaType}&id={item.id}"
                class="of-home-hero__play of-home-hero__play--textlink"
                tabindex={idx === index ? 0 : -1}
              >
                <span>Start watching</span>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M7 17 17 7M7 7h10v10" />
                </svg>
              </a>

              <a
                href="/watch?type={item.mediaType}&id={item.id}#details"
                class="of-home-hero__icon-btn"
                aria-label="Details for {item.title}"
                title="More info"
                tabindex={idx === index ? 0 : -1}
              >
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v5M12 8h.01" stroke-linecap="round" />
                </svg>
              </a>

              <button
                type="button"
                class="of-home-hero__icon-btn of-home-hero__heart"
                class:is-saved={saved}
                aria-label={saved ? "Remove from My List" : "Add to My List"}
                aria-pressed={saved}
                tabindex={idx === index ? 0 : -1}
                onclick={() => appStore.toggleWatchlist(item)}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill={saved ? "currentColor" : "none"}
                  stroke="currentColor"
                  stroke-width="1.8"
                  aria-hidden="true"
                >
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                </svg>
              </button>

              <QualityBadge {item} class="of-home-hero__quality" />
            </div>
          </div>
        </article>
      {/each}
    </div>

    {#if activeList.length > 1}
      <div class="of-home-hero__thumbs" role="tablist" aria-label="Featured posters">
        {#each activeList as item, idx (`thumb-${kind}-${item.id}`)}
          {@const thumbUrl = tmdbImage(item.posterPath || item.backdropPath, "w342")}
          <button
            type="button"
            role="tab"
            class="of-home-hero__thumb"
            class:is-active={idx === index}
            aria-selected={idx === index}
            aria-label="Show {item.title}"
            style={thumbUrl ? `background-image: url("${thumbUrl}")` : ""}
            onclick={() => goTo(idx)}
          >
            {#if !thumbUrl}
              <span class="thumb-fallback">{item.title.slice(0, 2)}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/if}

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

    {#if activeTrailerKey}
      <button
        type="button"
        class="of-home-hero__mute"
        aria-label={muted ? "Unmute trailer" : "Mute trailer"}
        aria-pressed={!muted}
        title={muted ? "Unmute trailer" : "Mute trailer"}
        onclick={toggleMute}
      >
        {#if muted}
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

  /* Seamless bottom fade into page midnight background */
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

  .of-home-hero__slide {
    position: absolute;
    inset: 0;
    min-height: inherit;
    opacity: 0;
    visibility: hidden;
    z-index: 1;
    background: #070b16;
  }

  .of-home-hero__slide::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    background: linear-gradient(135deg, #08101e, #050711);
  }

  .of-home-hero__bg {
    position: absolute;
    inset: 0;
    z-index: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 20%;
    pointer-events: none;
  }

  .of-home-hero__slide.is-active {
    opacity: 1;
    visibility: visible;
    z-index: 2;
  }

  /* Parallax curtain-wipe matching OnlyFlix (outgoing 0 -> -100% on top, incoming +14% -> 0 underneath) */
  .of-home-hero__slide.of-slide-leaving {
    opacity: 1;
    visibility: visible;
    z-index: 3;
    pointer-events: none;
    animation: ofHeroSlideLeaveNext 640ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
  }

  .of-home-hero__slide.of-slide-leaving.is-dir-prev {
    animation-name: ofHeroSlideLeavePrev;
  }

  .of-home-hero__slide.of-slide-entering {
    opacity: 1;
    visibility: visible;
    z-index: 2;
    animation: ofHeroSlideEnterNext 640ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
  }

  .of-home-hero__slide.of-slide-entering.is-dir-prev {
    animation-name: ofHeroSlideEnterPrev;
  }

  @keyframes ofHeroSlideLeaveNext {
    from { transform: translate3d(0, 0, 0); }
    to { transform: translate3d(-100%, 0, 0); }
  }

  @keyframes ofHeroSlideLeavePrev {
    from { transform: translate3d(0, 0, 0); }
    to { transform: translate3d(100%, 0, 0); }
  }

  @keyframes ofHeroSlideEnterNext {
    from { transform: translate3d(14.3%, 0, 0); }
    to { transform: translate3d(0, 0, 0); }
  }

  @keyframes ofHeroSlideEnterPrev {
    from { transform: translate3d(-14.3%, 0, 0); }
    to { transform: translate3d(0, 0, 0); }
  }

  .of-home-hero__trailer {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
    opacity: 0;
    transition: opacity 600ms ease;
  }

  .of-home-hero__trailer.is-loaded {
    opacity: 1;
  }

  .of-home-hero__trailer-frame {
    position: absolute;
    top: 50%;
    left: 50%;
    width: max(100%, 177.78vh);
    height: max(100%, 56.25vw);
    transform: translate(-50%, -50%) scale(1.06);
    border: 0;
    pointer-events: none;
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

  .of-home-hero__shade {
    position: absolute;
    inset: 0;
    z-index: 1;
    background:
      linear-gradient(
        90deg,
        rgba(5, 8, 17, 0.88) 0%,
        rgba(5, 8, 17, 0.56) 34%,
        rgba(5, 8, 17, 0.18) 64%,
        rgba(5, 8, 17, 0.5) 100%
      ),
      radial-gradient(circle at 72% 22%, rgba(0, 207, 255, 0.08), transparent 26%),
      linear-gradient(
        180deg,
        rgba(5, 8, 17, 0.48) 0%,
        rgba(5, 8, 17, 0.08) 32%,
        rgba(5, 8, 17, 0.36) 76%,
        rgba(11, 15, 26, 0.92) 100%
      );
  }

  .of-home-hero__content {
    position: relative;
    z-index: 8;
    width: min(720px, calc(100% - 48px));
    min-height: clamp(640px, 96vh, 918px);
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: flex-start;
    padding: clamp(92px, 12vh, 130px) 0 clamp(210px, 26vh, 270px);
    margin-left: clamp(22px, 11vw, 167px);
  }

  .of-home-hero__title-link {
    display: inline-block;
    color: #ffffff;
    transition: opacity 220ms ease;
  }

  .of-home-hero__title-link:hover {
    opacity: 0.9;
  }

  .of-home-hero__title {
    margin: 0 0 22px;
    max-width: 14ch;
    color: #ffffff;
    font-size: clamp(2.4rem, 5.2vw, 4.9rem);
    line-height: 0.93;
    font-weight: 900;
    letter-spacing: -0.055em;
    text-transform: uppercase;
    text-shadow: 0 18px 60px rgba(0, 0, 0, 0.52);
  }

  .of-home-hero__meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 8px;
    color: rgba(241, 245, 249, 0.84);
    font-size: 0.96rem;
    line-height: 1.25;
    font-weight: 500;
    text-shadow: 0 8px 24px rgba(0, 0, 0, 0.48);
  }

  .meta-dot {
    opacity: 0.55;
  }

  .of-home-hero__rating {
    --of-rating-color: #94a3b8;
    --of-rating-progress: 0%;
    position: relative;
    width: 46px;
    height: 46px;
    flex: 0 0 46px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    color: #ffffff;
    background: conic-gradient(
      var(--of-rating-color) 0 var(--of-rating-progress),
      rgba(148, 163, 184, 0.18) var(--of-rating-progress) 100%
    );
    box-shadow: 0 0 18px rgba(0, 0, 0, 0.4);
  }

  .of-home-hero__rating::before {
    content: "";
    position: absolute;
    inset: 4px;
    border-radius: inherit;
    background: rgba(5, 8, 17, 0.92);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
  }

  .of-home-hero__rating-core {
    position: relative;
    z-index: 1;
    font-size: 0.82rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    font-variant-numeric: tabular-nums;
  }

  .of-home-hero__rating--excellent { --of-rating-color: #22c55e; }
  .of-home-hero__rating--good { --of-rating-color: #84cc16; }
  .of-home-hero__rating--ok { --of-rating-color: #eab308; }
  .of-home-hero__rating--low { --of-rating-color: #f97316; }
  .of-home-hero__rating--weak { --of-rating-color: #ef4444; }
  .of-home-hero__rating--empty { --of-rating-color: #64748b; }

  .of-home-hero__actions {
    margin-top: 22px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 18px;
  }

  .of-home-hero__play--textlink {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 0 4px;
    color: #ffffff;
    font-size: 0.94rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    border-bottom: 1px solid rgba(255, 255, 255, 0.52);
    transition: color 180ms ease, border-color 180ms ease;
  }

  .of-home-hero__play--textlink:hover {
    color: #ffffff;
    border-bottom-color: var(--cyan);
  }

  .of-home-hero__icon-btn {
    width: 40px;
    height: 40px;
    border: 0;
    padding: 0;
    background: transparent;
    color: rgba(241, 245, 249, 0.86);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: color 180ms ease, transform 180ms ease;
  }

  .of-home-hero__icon-btn:hover {
    color: #ffffff;
  }

  .of-home-hero__heart {
    color: rgba(244, 114, 130, 0.88);
  }

  .of-home-hero__heart.is-saved,
  .of-home-hero__heart:hover {
    color: #ff4d6d;
  }

  /* Centered bottom vertical poster dock */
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
    transition:
      opacity 340ms ease,
      transform 200ms ease,
      border-color 200ms ease,
      box-shadow 200ms ease;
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
    box-shadow:
      0 0 0 2px rgba(0, 207, 255, 0.26),
      0 0 30px rgba(0, 207, 255, 0.46),
      0 22px 60px rgba(0, 0, 0, 0.42);
    transform: translateY(-4px) scale(1.035);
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

  /* MOVIES / TV SHOWS switcher */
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

  .of-home-hero__kind:hover:not(:disabled) {
    color: rgba(255, 255, 255, 0.88);
  }

  .of-home-hero__kind.is-active {
    color: rgba(255, 255, 255, 0.92);
  }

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

  .of-home-hero__kind.is-active::after {
    transform: scaleX(1);
  }

  .of-home-hero__kind.is-disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }

  @media (max-width: 900px) {
    .of-home-hero__content {
      margin-left: 24px;
      padding-bottom: 220px;
    }

    .of-home-hero__thumbs {
      overflow-x: auto;
      justify-content: flex-start;
      scrollbar-width: none;
      bottom: 98px;
    }

    .of-home-hero__thumbs::-webkit-scrollbar {
      display: none;
    }

    .of-home-hero__thumb {
      width: 52px;
      height: 78px;
      flex-basis: 52px;
    }

    .of-home-hero__kind-switch {
      bottom: 54px;
    }
  }

  @media (max-width: 720px) {
    .of-home-hero {
      min-height: clamp(560px, 80dvh, 660px);
    }

    .of-home-hero__content {
      min-height: clamp(560px, 80dvh, 660px);
      width: calc(100% - 32px);
      margin-left: 16px;
      padding: calc(var(--nav-height) + env(safe-area-inset-top, 0px) + 40px) 0 176px;
      justify-content: flex-end;
    }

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

    .of-home-hero__icon-btn,
    .of-home-hero__kind {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
