<script lang="ts">
  import { toasts } from "#lib/components/ui/toast.svelte";
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { appStore } from "#lib/state.svelte";
  import {
    countdownLabel,
    formatReleaseDate,
    releaseKindLabel,
    toReminder,
    type UpcomingItem,
  } from "#lib/upcoming";

  let {
    item,
    onTrailer,
    now = new Date(),
  }: {
    item: UpcomingItem;
    onTrailer?: (item: UpcomingItem) => void;
    now?: Date;
  } = $props();

  const tvMode = $derived(appStore.tvMode);
  const backdrop = $derived(
    mediaImageUrl(item.backdropPath || item.posterPath, "w780", "w342", tvMode, 342),
  );
  const poster = $derived(
    tvMode ? null : mediaImageUrl(item.posterPath || item.backdropPath, "w500", "w185", false, 185),
  );
  const badge = $derived(countdownLabel(item, now));
  const dateLabel = $derived(formatReleaseDate(item.releaseDate, now));
  const kindLabel = $derived(releaseKindLabel(item.releaseKind));
  const reminded = $derived(appStore.isReminded(item.id, item.mediaType));

  function toggleRemind(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const added = appStore.toggleReminder(toReminder(item));
    if (added && !appStore.isInWatchlist(item.id, item.mediaType)) {
      appStore.toggleWatchlist(item);
    }
    toasts.show(
      added ? `Reminder set for ${item.title}` : `Reminder removed for ${item.title}`,
      "info",
      2600,
    );
  }
</script>

<article class="upcoming-card">
  <a href="/watch?type={item.mediaType}&id={item.id}" class="upcoming-card__link" aria-label={item.title}>
    <div
      class="upcoming-card__bg"
      style={tvMode ? "" : [
        backdrop ? `--card-backdrop: url("${backdrop}")` : "",
        poster ? `--card-poster: url("${poster}")` : "",
      ]
        .filter(Boolean)
        .join("; ")}
    >
      {#if tvMode && backdrop}
        <img src={backdrop} alt="" width="342" height="192" loading="lazy" decoding="async" class="upcoming-card__img" />
      {:else if !backdrop}
        <span class="fallback">{item.title}</span>
      {/if}
    </div>
    <div class="upcoming-card__shade"></div>

    <div class="upcoming-card__top">
      <span class="badge-countdown">{badge}</span>
      <span class="badge-kind" class:is-cinema={item.releaseKind === "cinema"}>{kindLabel}</span>
    </div>

    <div class="upcoming-card__copy">
      <h3>{item.title}</h3>
      <span class="upcoming-card__date">{dateLabel}</span>
    </div>
  </a>

  {#if !tvMode}
    <div class="upcoming-card__actions">
      {#if onTrailer}
        <button
          type="button"
          class="action-btn"
          aria-label="Watch trailer for {item.title}"
          onclick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onTrailer(item);
          }}
        >
          <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
          <span>Trailer</span>
        </button>
      {/if}
      <button
        type="button"
        class="action-btn"
        class:is-reminded={reminded}
        aria-label={reminded ? `Remove reminder for ${item.title}` : `Remind me about ${item.title}`}
        aria-pressed={reminded}
        onclick={toggleRemind}
      >
        <svg viewBox="0 0 24 24" width="13" height="13" fill={reminded ? "currentColor" : "none"} stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        <span>{reminded ? "Reminded" : "Remind"}</span>
      </button>
    </div>
  {/if}
</article>

<style>
  .upcoming-card {
    position: relative;
    width: 100%;
    aspect-ratio: 269 / 146;
    background: #050811;
    overflow: hidden;
    isolation: isolate;
  }

  .upcoming-card__link {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    color: #fff;
  }

  .upcoming-card__bg {
    position: absolute;
    inset: 0;
    background-color: rgba(10, 14, 27, 0.78);
    background-image: var(--card-backdrop);
    background-size: cover;
    background-position: center 22%;
    transition: filter 240ms ease;
  }

  .upcoming-card__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .upcoming-card:hover .upcoming-card__bg {
    filter: brightness(0.75);
  }

  .fallback {
    display: grid;
    place-items: center;
    height: 100%;
    padding: 1rem;
    text-align: center;
    font-size: 0.84rem;
    color: var(--text-muted);
    background: linear-gradient(145deg, #131b31, #070b16);
  }

  .upcoming-card__shade {
    position: absolute;
    inset: 0;
    z-index: 1;
    background: linear-gradient(180deg, rgba(5, 8, 17, 0.62) 0%, rgba(5, 8, 17, 0.14) 42%, rgba(5, 8, 17, 0.9) 100%);
  }

  .upcoming-card__top {
    position: absolute;
    top: 8px;
    left: 8px;
    right: 8px;
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    pointer-events: none;
  }

  .badge-countdown,
  .badge-kind {
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .badge-countdown {
    background: rgba(5, 8, 17, 0.82);
    border: 1px solid rgba(0, 207, 255, 0.5);
    color: var(--cyan);
  }

  .badge-kind {
    background: rgba(91, 124, 255, 0.86);
    color: #fff;
  }

  .badge-kind.is-cinema {
    background: rgba(245, 158, 11, 0.9);
    color: #0b0f1a;
  }

  .upcoming-card__copy {
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 10px;
    z-index: 3;
    transition: transform 200ms ease;
  }

  .upcoming-card:hover .upcoming-card__copy,
  .upcoming-card:focus-within .upcoming-card__copy {
    transform: translateY(-28px);
  }

  .upcoming-card__copy h3 {
    margin: 0;
    font-size: 0.84rem;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.85);
  }

  .upcoming-card__date {
    font-size: 0.68rem;
    color: rgba(226, 232, 240, 0.82);
  }

  .upcoming-card__actions {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 8px;
    z-index: 5;
    display: flex;
    gap: 6px;
    opacity: 0;
    transform: translateY(6px);
    transition: opacity 180ms ease, transform 180ms ease;
  }

  .upcoming-card:hover .upcoming-card__actions,
  .upcoming-card:focus-within .upcoming-card__actions {
    opacity: 1;
    transform: translateY(0);
  }

  .action-btn {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 26px;
    padding: 0 8px;
    border: 1px solid rgba(255, 255, 255, 0.22);
    border-radius: 6px;
    background: rgba(11, 16, 32, 0.86);
    color: #fff;
    font-size: 0.68rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .action-btn:hover {
    background: rgba(91, 124, 255, 0.45);
    border-color: var(--cyan);
  }

  .action-btn.is-reminded {
    background: rgba(0, 207, 255, 0.2);
    border-color: var(--cyan);
    color: var(--cyan);
  }

  @media (max-width: 720px), (pointer: coarse) {
    .upcoming-card {
      aspect-ratio: 2 / 3;
    }
    .upcoming-card__bg {
      background-image: var(--card-poster);
      background-position: center;
    }
    .upcoming-card__copy {
      bottom: 42px;
      transform: none !important;
    }
    .upcoming-card__actions {
      opacity: 1;
      transform: none;
    }
    .action-btn {
      min-height: 30px;
      padding: 0 6px;
    }
  }
</style>
