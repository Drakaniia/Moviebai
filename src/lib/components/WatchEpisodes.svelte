<script lang="ts">
  import Segmented from "#lib/components/ui/Segmented.svelte";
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
  let view = $state<"cards" | "ratings">("cards");
  const ratedEpisodes = $derived(episodes.filter((ep) => ep.voteAverage > 0));
  const showRatings = $derived(view === "ratings" && ratedEpisodes.length > 0);
  const seasonAvg = $derived(
    ratedEpisodes.length > 0
      ? ratedEpisodes.reduce((sum, ep) => sum + ep.voteAverage, 0) / ratedEpisodes.length
      : 0,
  );

  function ratingTier(score: number): string {
    if (!score || score <= 0) return "unrated";
    if (score >= 8.5) return "awesome";
    if (score >= 7.5) return "great";
    if (score >= 6.5) return "good";
    return "low";
  }
</script>

<section class="episodes-section">
  <div class="season-bar">
    <div class="season-heading">
      <h2>EPISODES</h2>
      {#if seasonAvg > 0}
        <span class="season-avg">★ {seasonAvg.toFixed(1)} avg</span>
      {/if}
    </div>
    <div class="season-controls">
      {#if ratedEpisodes.length > 0}
        <Segmented
          label="Episode view"
          bind:value={view}
          options={[
            { label: "Cards", value: "cards" },
            { label: "Ratings", value: "ratings" },
          ]}
        />
      {/if}
      <div class="season-pills">
        {#each seasons as season (season.seasonNumber)}
          <button
            type="button"
            class:active={selectedSeason === season.seasonNumber}
            aria-current={selectedSeason === season.seasonNumber ? "true" : undefined}
            onclick={() => onSelect(season.seasonNumber, 1)}
          >
            {season.name}
          </button>
        {/each}
      </div>
    </div>
  </div>

  {#if loading}
    <p class="muted" role="status" aria-live="polite">Loading episodes…</p>
  {:else if error}
    <div class="empty-state">
      <p>{error}</p>
    </div>
  {:else if episodes.length > 0 && showRatings}
    <div class="rating-grid">
      {#each episodes as ep (ep.id)}
        <button
          type="button"
          class={`rating-tile ${ratingTier(ep.voteAverage)}`}
          class:active={ep.episodeNumber === selectedEpisode}
          aria-current={ep.episodeNumber === selectedEpisode ? "true" : undefined}
          aria-label={`Episode ${ep.episodeNumber}: ${ep.name}${ep.voteAverage > 0 ? `, rated ${ep.voteAverage.toFixed(1)} out of 10` : ", unrated"}`}
          title={`E${ep.episodeNumber}: ${ep.name}${ep.voteAverage > 0 ? ` (${ep.voteAverage.toFixed(1)}/10)` : ""}`}
          onclick={() => onSelect(selectedSeason, ep.episodeNumber)}
        >
          <small>E{ep.episodeNumber}</small>
          <strong>{ep.voteAverage > 0 ? ep.voteAverage.toFixed(1) : "—"}</strong>
        </button>
      {/each}
    </div>
  {:else if episodes.length > 0}
    <div class="episode-grid">
      {#each episodes as ep (ep.id)}
        {@const stillUrl = mediaImageUrl(ep.stillPath, "w342", "w185", tvMode, 160)}
        <button
          type="button"
          class="ep-card"
          class:active={ep.episodeNumber === selectedEpisode}
          aria-current={ep.episodeNumber === selectedEpisode ? "true" : undefined}
          onclick={() => onSelect(selectedSeason, ep.episodeNumber)}
        >
          <div class="ep-still">
            {#if stillUrl}
              <img
                src={stillUrl}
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
            {#if ep.runtime || ep.voteAverage > 0}
              <small>
                {#if ep.voteAverage > 0}<span class="ep-rating">★ {ep.voteAverage.toFixed(1)}</span>{/if}
                {#if ep.runtime && ep.voteAverage > 0} · {/if}
                {#if ep.runtime}{ep.runtime}m{/if}
              </small>
            {/if}
            {#if ep.overview}
              <p>{ep.overview}</p>
            {/if}
          </div>
        </button>
      {/each}
    </div>
  {:else}
    <div class="empty-state">
      <p>No episodes available for this season.</p>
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

  .season-heading {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  .season-avg {
    font-size: 0.78rem;
    font-weight: 700;
    color: var(--gold);
    font-variant-numeric: tabular-nums;
  }

  .season-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
  }

  .ep-rating {
    color: var(--gold);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rating-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(64px, 1fr));
    gap: 0.5rem;
  }

  .rating-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.12rem;
    padding: 0.55rem 0.4rem;
    border-radius: 8px;
    border: 1px solid transparent;
    background: var(--bg-elevated);
    color: #fff;
    cursor: pointer;
    transition: transform 120ms ease, border-color 120ms ease;
  }

  .rating-tile small {
    font-size: 0.72rem;
    color: rgba(255, 255, 255, 0.94);
  }

  .rating-tile strong {
    font-size: 0.96rem;
    font-variant-numeric: tabular-nums;
  }
  .rating-tile.awesome { background: #0f766e; }
  .rating-tile.great { background: #166534; }
  .rating-tile.good { background: #854d0e; }
  .rating-tile.low { background: #b91c1c; }
  .rating-tile.unrated { color: var(--text-muted); border-color: var(--border); }
  .rating-tile.unrated small { color: var(--text-muted); }
  .rating-tile.active { border-color: var(--cyan); box-shadow: 0 0 0 1px var(--cyan); }
  @media (hover: hover) and (pointer: fine) {
    .rating-tile:hover { transform: translateY(-1px); }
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
