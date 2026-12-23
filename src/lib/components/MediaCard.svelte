<script lang="ts">
  import QualityBadge from "#lib/components/QualityBadge.svelte";
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { appStore } from "#lib/state.svelte";
  import { genreNames } from "#lib/tmdb";
  import type { MediaItem } from "#lib/types";

  let {
    item,
    progressRatio = 0,
    subtitle = "",
    href = "",
    rank = 0,
  }: {
    item: MediaItem;
    progressRatio?: number;
    subtitle?: string;
    href?: string;
    rank?: number;
  } = $props();

  const tvMode = $derived(appStore.tvMode);
  const link = $derived(href || `/watch?type=${item.mediaType}&id=${item.id}`);
  const backdrop = $derived(
    mediaImageUrl(item.backdropPath || item.posterPath, "w780", "w342", tvMode, 342),
  );
  const poster = $derived(
    tvMode ? null : mediaImageUrl(item.posterPath || item.backdropPath, "w500", "w185", false, 185),
  );
  const year = $derived(item.releaseDate ? item.releaseDate.slice(0, 4) : "");
  const genres = $derived(genreNames(item.genreIds, 3));
  const saved = $derived(appStore.isInWatchlist(item.id, item.mediaType));
  const clampedProgress = $derived(
    Math.max(0, Math.min(100, Math.round(progressRatio * 100))),
  );
  const ratingColor = $derived(
    item.voteAverage >= 7.5
      ? "#22c55e"
      : item.voteAverage >= 6.5
        ? "#84cc16"
        : item.voteAverage >= 5.5
          ? "#eab308"
          : "#f97316",
  );
</script>

<article class="of-media-card" class:of-media-card--ranked={rank > 0}>
  <a href={link} class="of-media-card__link" aria-label={item.title}>
    <div
      class="of-media-card__backdrop"
      style={tvMode ? "" : [
        backdrop ? `--card-backdrop: url("${backdrop}")` : "",
        poster ? `--card-poster: url("${poster}")` : "",
      ]
        .filter(Boolean)
        .join("; ")}
    >
      {#if tvMode && backdrop}
        <img
          src={backdrop}
          alt=""
          width="342"
          height="192"
          loading="lazy"
          decoding="async"
          class="of-media-card__img"
        />
      {:else if !backdrop}
        <span class="backdrop-fallback">{item.title}</span>
      {/if}
    </div>

    <div class="of-media-card__shade"></div>

    {#if rank > 0}
      <span class="of-media-card__rank" aria-hidden="true">{rank}</span>
    {/if}

    <div class="of-media-card__logo">
      <span class="of-media-card__title-fallback">{item.title}</span>
    </div>

    {#if !tvMode}
      <div class="of-media-card__info">
        <h3 class="of-media-card__title">{item.title}</h3>
        <div class="of-media-card__meta">
          {#if item.voteAverage > 0}
            <span class="meta-rating" style="color: {ratingColor}">★ {item.voteAverage.toFixed(1)}</span>
          {/if}
          {#if subtitle}
            <span>{subtitle}</span>
          {:else}
            <span>{item.mediaType === "tv" ? "TV Series" : "Movie"}</span>
          {/if}
          {#if year}
            <span>{year}</span>
          {/if}
        </div>
        <div class="of-media-card__bottom">
          <span class="of-media-card__genres">
            {genres.length > 0 ? genres.join(", ") : item.mediaType === "tv" ? "Series" : "Cinema"}
          </span>
          <QualityBadge {item} class="of-media-card__quality" />
        </div>
      </div>
    {/if}

    {#if clampedProgress > 0}
      <div class="progress-track">
        <div class="progress-fill" style="width: {clampedProgress}%"></div>
      </div>
    {/if}
    {#if !tvMode}
      <span class="of-media-card__play" aria-hidden="true"></span>
    {/if}
  </a>

  {#if !tvMode}
    <button
      type="button"
      class="of-media-card__heart"
      class:is-ranked={rank > 0}
      class:is-saved={saved}
      aria-label={saved ? `Remove ${item.title} from My List` : `Add ${item.title} to My List`}
      aria-pressed={saved}
      onclick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        appStore.toggleWatchlist(item);
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width="15"
        height="15"
        fill={saved ? "currentColor" : "none"}
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
      </svg>
    </button>
  {/if}
</article>

<style>
  .of-media-card {
    position: relative;
    width: 100%;
    aspect-ratio: 269 / 146;
    background: #050811;
    border-radius: 0;
    overflow: hidden;
    isolation: isolate;
    transition: filter 220ms ease, box-shadow 220ms ease;
  }

  .of-media-card__link {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    color: #ffffff;
  }

  .of-media-card__backdrop {
    position: absolute;
    inset: 0;
    background-color: rgba(10, 14, 27, 0.76);
    background-image: var(--card-backdrop);
    background-size: cover;
    background-position: center 22%;
    background-repeat: no-repeat;
    filter: none;
    transition: filter 280ms ease;
  }

  .of-media-card__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 22%;
    display: block;
  }

  .of-media-card:hover .of-media-card__backdrop,
  .of-media-card:focus-within .of-media-card__backdrop {
    filter: brightness(0.86) saturate(1.04);
  }

  .backdrop-fallback {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    padding: 1rem;
    text-align: center;
    font-weight: 700;
    font-size: 0.85rem;
    color: rgba(241, 245, 249, 0.55);
    background: linear-gradient(145deg, #131b31, #070b16);
  }

  .of-media-card__shade {
    position: absolute;
    inset: 0;
    z-index: 1;
    background: linear-gradient(
      180deg,
      rgba(5, 8, 17, 0.16) 0%,
      rgba(5, 8, 17, 0.06) 40%,
      rgba(5, 8, 17, 0.72) 100%
    );
    transition: background 280ms ease;
  }

  .of-media-card:hover .of-media-card__shade,
  .of-media-card:focus-within .of-media-card__shade {
    background: linear-gradient(
      180deg,
      rgba(5, 8, 17, 0.28) 0%,
      rgba(5, 8, 17, 0.42) 44%,
      rgba(5, 8, 17, 0.92) 100%
    );
  }

  /* Ranked numeral (Best 1..10 rails) */
  .of-media-card__rank {
    position: absolute;
    top: 8px;
    left: 10px;
    z-index: 4;
    font-family: Georgia, "Times New Roman", serif;
    font-size: 1.55rem;
    font-weight: 700;
    line-height: 1;
    color: rgba(124, 152, 255, 0.96);
    text-shadow: 0 2px 8px rgba(0, 0, 0, 0.85);
    pointer-events: none;
  }

  /* Resting bottom-left title emblem — clears quickly so hover metadata never collides */
  .of-media-card__logo {
    position: absolute;
    left: 12px;
    right: 42px;
    bottom: 10px;
    z-index: 3;
    opacity: 1;
    transition: opacity 120ms ease;
    pointer-events: none;
  }

  .of-media-card:hover .of-media-card__logo,
  .of-media-card:focus-within .of-media-card__logo {
    opacity: 0;
  }

  :global(html.tv-mode) .of-media-card:focus-within .of-media-card__logo {
    opacity: 1;
  }

  :global(html.tv-mode) .of-media-card:focus-within .of-media-card__backdrop {
    filter: none;
  }

  :global(html.tv-mode) .of-media-card__logo {
    right: 12px;
  }

  .of-media-card__title-fallback {
    display: block;
    font-size: 0.88rem;
    font-weight: 800;
    line-height: 1.1;
    letter-spacing: -0.02em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.95);
    text-shadow: 0 3px 14px rgba(0, 0, 0, 0.88);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Hover metadata slide-up — exact OnlyFlix 340ms cubic-bezier(.2,.85,.24,1) 40ms */
  .of-media-card__info {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 10px;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: 3px;
    opacity: 0;
    transform: translate3d(0, 14px, 0);
    pointer-events: none;
    transition:
      opacity 280ms ease 40ms,
      transform 340ms cubic-bezier(0.2, 0.85, 0.24, 1) 40ms;
    will-change: opacity, transform;
  }

  .of-media-card:hover .of-media-card__info,
  .of-media-card:focus-within .of-media-card__info {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }

  .of-media-card__title {
    margin: 0;
    font-size: 0.84rem;
    font-weight: 700;
    line-height: 1.2;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .of-media-card__meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.7rem;
    font-weight: 600;
    color: rgba(226, 232, 240, 0.82);
    white-space: nowrap;
  }

  .meta-rating {
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .of-media-card__bottom {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .of-media-card__genres {
    font-size: 0.67rem;
    color: rgba(203, 213, 225, 0.76);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Top-left watchlist heart (moves bottom-right on ranked cards) */
  .of-media-card__heart {
    position: absolute;
    top: 9px;
    left: 9px;
    z-index: 12;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: rgba(244, 114, 130, 0.82);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0.88;
    transition: color 180ms ease, opacity 180ms ease, filter 180ms ease;
  }

  .of-media-card__heart.is-ranked {
    top: auto;
    left: auto;
    right: 9px;
    bottom: 9px;
  }

  .of-media-card__heart:hover,
  .of-media-card__heart.is-saved {
    opacity: 1;
    color: #ff4d6d;
  }

  /* Top-right 26x26 circular play icon */
  .of-media-card__play {
    position: absolute;
    top: 9px;
    right: 9px;
    z-index: 4;
    width: 26px;
    height: 26px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: rgba(6, 9, 18, 0.45);
    color: rgba(255, 255, 255, 0.92);
    border: 1px solid rgba(255, 255, 255, 0.22);
    opacity: 0.9;
    pointer-events: none;
    transition: background-color 180ms ease, border-color 180ms ease, color 180ms ease;
  }

  .of-media-card__play::before {
    content: "";
    display: block;
    width: 0;
    height: 0;
    margin-left: 2px;
    border-top: 4.5px solid transparent;
    border-bottom: 4.5px solid transparent;
    border-left: 7.5px solid currentColor;
  }

  .of-media-card:hover .of-media-card__play {
    color: #ffffff;
    background: rgba(80, 110, 255, 0.55);
    border-color: rgba(255, 255, 255, 0.42);
    opacity: 1;
  }

  .progress-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 8;
    height: 3px;
    background: rgba(255, 255, 255, 0.22);
  }

  .progress-fill {
    height: 100%;
    background: var(--cyan);
  }

  @media (max-width: 720px) {
    .of-media-card {
      aspect-ratio: 2 / 3;
    }

    .of-media-card__backdrop {
      background-image: var(--card-poster);
      background-position: center;
    }

    .of-media-card__play {
      width: 30px;
      height: 30px;
    }
  }

  @media (max-width: 720px), (pointer: coarse) {
    .of-media-card__heart {
      top: 0;
      left: 0;
      width: 44px;
      height: 44px;
    }

    .of-media-card__heart.is-ranked {
      top: auto;
      left: auto;
      right: 0;
      bottom: 0;
    }
  }
</style>
