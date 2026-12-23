<script lang="ts">
  import QualityBadge from "#lib/components/QualityBadge.svelte";
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { appStore } from "#lib/state.svelte";
  import { genreNames } from "#lib/tmdb";
  import type { MediaItem } from "#lib/types";
  import type { HeroTrailerController } from "./hero-trailer.svelte";

  let {
    item,
    idx,
    isActive,
    isEntering,
    isLeaving,
    isDirPrev,
    trailerKey,
    trailer,
  }: {
    item: MediaItem;
    idx: number;
    isActive: boolean;
    isEntering: boolean;
    isLeaving: boolean;
    isDirPrev: boolean;
    trailerKey: string | null;
    trailer: HeroTrailerController;
  } = $props();

  const tvMode = $derived(appStore.tvMode);
  const bgUrl = $derived(mediaImageUrl(item.backdropPath || item.posterPath, "w1280", "w780", tvMode, 780));
  const genres = $derived(genreNames(item.genreIds, 3));
  const score = $derived(item.voteAverage);
  const saved = $derived(appStore.isInWatchlist(item.id, item.mediaType));

  function ratingTier(val: number): string {
    if (val >= 7.5) return "excellent";
    if (val >= 6.5) return "good";
    if (val >= 5.5) return "ok";
    if (val >= 4.0) return "low";
    if (val > 0) return "weak";
    return "empty";
  }
</script>

<article
  class="of-home-hero__slide"
  class:is-active={isActive}
  class:of-slide-entering={isEntering}
  class:of-slide-leaving={isLeaving}
  class:is-dir-prev={isDirPrev}
  aria-hidden={!isActive}
>
  {#if bgUrl}
    <img
      src={bgUrl}
      alt=""
      width="1280"
      height="720"
      class="of-home-hero__bg"
      decoding="async"
      fetchpriority={idx === 0 || tvMode ? "high" : undefined}
      loading={idx === 0 || tvMode ? undefined : "lazy"}
    />
  {/if}
  {#if !tvMode && isActive && trailerKey}
    <div class="of-home-hero__trailer" class:is-loaded={trailer.loaded} aria-hidden="true">
      {#key `${item.mediaType}-${item.id}-${trailerKey}`}
        <iframe
          bind:this={trailer.iframe}
          class="of-home-hero__trailer-frame"
          src="https://www.youtube-nocookie.com/embed/{trailerKey}?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&enablejsapi=1"
          title="{item.title} Trailer"
          allow="autoplay; encrypted-media; picture-in-picture"
          tabindex="-1"
          onload={trailer.handleLoad}
        ></iframe>
      {/key}
    </div>
  {/if}

  <div class="of-home-hero__shade"></div>

  <div class="of-home-hero__content">
    <a
      href="/watch?type={item.mediaType}&id={item.id}"
      class="of-home-hero__title-link of-home-hero__title-link--text"
      tabindex={isActive ? 0 : -1}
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
        tabindex={isActive ? 0 : -1}
      >
        <span>Start watching</span>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M7 17 17 7M7 7h10v10" />
        </svg>
      </a>

      {#if !tvMode}
        <a
          href="/watch?type={item.mediaType}&id={item.id}#details"
          class="of-home-hero__icon-btn"
          aria-label="Details for {item.title}"
          title="More info"
          tabindex={isActive ? 0 : -1}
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
          tabindex={isActive ? 0 : -1}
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
      {/if}

      <QualityBadge {item} class="of-home-hero__quality" />
    </div>
  </div>
</article>

<style>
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

  .of-home-hero__trailer.is-loaded { opacity: 1; }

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

  .of-home-hero__shade {
    position: absolute;
    inset: 0;
    z-index: 1;
    background:
      linear-gradient(90deg, rgba(5, 8, 17, 0.88) 0%, rgba(5, 8, 17, 0.56) 34%, rgba(5, 8, 17, 0.18) 64%, rgba(5, 8, 17, 0.5) 100%),
      radial-gradient(circle at 72% 22%, rgba(0, 207, 255, 0.08), transparent 26%),
      linear-gradient(180deg, rgba(5, 8, 17, 0.48) 0%, rgba(5, 8, 17, 0.08) 32%, rgba(5, 8, 17, 0.36) 76%, rgba(11, 15, 26, 0.92) 100%);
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

  .of-home-hero__title-link:hover { opacity: 0.9; }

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

  .meta-dot { opacity: 0.55; }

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
    background: conic-gradient(var(--of-rating-color) 0 var(--of-rating-progress), rgba(148, 163, 184, 0.18) var(--of-rating-progress) 100%);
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

  .of-home-hero__icon-btn:hover { color: #ffffff; }
  .of-home-hero__heart { color: rgba(244, 114, 130, 0.88); }
  .of-home-hero__heart.is-saved,
  .of-home-hero__heart:hover { color: #ff4d6d; }

  @media (max-width: 900px) {
    .of-home-hero__content {
      margin-left: 24px;
      padding-bottom: 220px;
    }
  }

  @media (max-width: 720px) {
    .of-home-hero__content {
      min-height: clamp(560px, 80dvh, 660px);
      width: calc(100% - 32px);
      margin-left: 16px;
      padding: calc(var(--nav-height) + env(safe-area-inset-top, 0px) + 40px) 0 176px;
      justify-content: flex-end;
    }

    .of-home-hero__icon-btn {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
