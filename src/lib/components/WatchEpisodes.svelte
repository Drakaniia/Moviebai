<script lang="ts">
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { appStore } from "#lib/state.svelte";
  import type { Episode, SeasonSummary } from "#lib/types";

  let {
    seasons,
    selectedSeason,
    selectedEpisode,
    episodes,
    loading,
    error,
    onSelect,
  }: {
    seasons: SeasonSummary[];
    selectedSeason: number;
    selectedEpisode: number;
    episodes: Episode[];
    loading: boolean;
    error: string;
    onSelect: (season: number, episode: number) => void;
  } = $props();

  const tvMode = $derived(appStore.tvMode);
</script>

<section class="episodes-section">
  <div class="season-bar">
    <h2>EPISODES</h2>
    <div class="season-pills">
      {#each seasons as season (season.seasonNumber)}
        <button
          type="button"
          class:active={selectedSeason === season.seasonNumber}
          onclick={() => onSelect(season.seasonNumber, 1)}
        >
          {season.name}
        </button>
      {/each}
    </div>
  </div>

  {#if loading}
    <p class="muted" role="status" aria-live="polite">Loading episodes...</p>
  {:else if error}
    <div class="empty-state">
      <p>{error}</p>
    </div>
  {:else if episodes.length > 0}
    <div class="episode-grid">
      {#each episodes as ep (ep.id)}
        <button
          type="button"
          class="ep-card"
          class:active={ep.episodeNumber === selectedEpisode}
          onclick={() => onSelect(selectedSeason, ep.episodeNumber)}
        >
          <div class="ep-still">
            {#if mediaImageUrl(ep.stillPath, "w342", "w185", tvMode, 160)}
              <img
                src={mediaImageUrl(ep.stillPath, "w342", "w185", tvMode, 160)}
                alt=""
                width="112"
                height="63"
                loading="lazy"
                decoding="async"
              />
            {:else}
              <span>E{ep.episodeNumber}</span>
            {/if}
          </div>
          <div class="ep-info">
            <strong>{ep.episodeNumber}. {ep.name}</strong>
            {#if ep.runtime}
              <small>{ep.runtime}m</small>
            {/if}
            {#if ep.overview}
              <p>{ep.overview}</p>
            {/if}
          </div>
        </button>
      {/each}
    </div>
  {/if}
</section>

<style>
  .episodes-section { margin-top: 1.75rem; }

  .muted {
    color: var(--text-muted);
    padding-block: 2rem;
    text-align: center;
  }

  .season-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.9rem;
  }

  .season-bar h2 {
    margin: 0;
    font-size: 1.2rem;
  }

  .season-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .season-pills button {
    padding: 0.38rem 0.78rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--bg-elevated);
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .season-pills button.active {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
  }

  .episode-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 0.75rem;
  }

  .ep-card {
    display: flex;
    gap: 0.75rem;
    text-align: left;
    padding: 0.65rem;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--bg-elevated);
  }

  .ep-card.active {
    border-color: var(--accent);
    background: rgba(91, 124, 255, 0.14);
  }

  .ep-still {
    flex: 0 0 112px;
    aspect-ratio: 16 / 9;
    border-radius: 8px;
    overflow: hidden;
    background: var(--bg-card);
    display: grid;
    place-items: center;
    font-weight: 700;
    color: var(--text-muted);
  }

  .ep-still img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .ep-info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .ep-info strong { font-size: 0.88rem; }
  .ep-info small { font-size: 0.74rem; color: var(--text-muted); }

  .ep-info p {
    margin: 0;
    font-size: 0.78rem;
    color: var(--text-muted);
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  @media (max-width: 680px) {
    .episode-grid { grid-template-columns: 1fr; }
    .ep-still { flex: 0 0 100px; }
    .season-pills button {
      min-height: 44px;
      display: inline-flex;
      align-items: center;
    }
  }
</style>
