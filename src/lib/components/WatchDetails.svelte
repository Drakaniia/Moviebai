<script lang="ts">
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { appStore } from "#lib/state.svelte";
  import type { MediaDetail } from "#lib/types";

  let { detail }: { detail: MediaDetail } = $props();
  const tvMode = $derived(appStore.tvMode);
  const posterUrl = $derived(mediaImageUrl(detail.posterPath, "w342", "w185", tvMode, 150));
</script>

<section id="details" class="details-card">
  {#if posterUrl}
    <img
      class="detail-poster"
      src={posterUrl}
      alt={detail.title}
      width="150"
      height="225"
      loading="lazy"
      decoding="async"
    />
  {/if}
  <div class="detail-copy">
    <div class="meta-pills">
      {#if detail.voteAverage > 0}
        <span class="pill gold">★ {detail.voteAverage.toFixed(1)}</span>
      {/if}
      {#if detail.releaseDate}
        <span class="pill">{detail.releaseDate.slice(0, 4)}</span>
      {/if}
      {#if detail.runtime}
        <span class="pill">{detail.runtime} min</span>
      {/if}
      {#if detail.imdbId}
        <span class="pill">{detail.imdbId}</span>
      {/if}
      {#each detail.genres as genre (genre.id)}
        <span class="pill">{genre.name}</span>
      {/each}
    </div>

    {#if detail.tagline}
      <p class="tagline">{detail.tagline}</p>
    {/if}
    <p class="overview">{detail.overview}</p>
  </div>
</section>

{#if detail.cast.length > 0}
  <section class="cast-section">
    <h2>CAST</h2>
    <div class="cast-strip">
      {#each detail.cast as person (person.id)}
        <div class="cast-card">
          <div class="avatar">
            {#if mediaImageUrl(person.profilePath, "w342", "w185", tvMode, 112)}
              <img
                src={mediaImageUrl(person.profilePath, "w342", "w185", tvMode, 112)}
                alt={person.name}
                width="112"
                height="112"
                loading="lazy"
                decoding="async"
              />
            {:else}
              <span>{person.name.slice(0, 2).toUpperCase()}</span>
            {/if}
          </div>
          <strong>{person.name}</strong>
          <small>{person.character}</small>
        </div>
      {/each}
    </div>
  </section>
{/if}

<style>
  .details-card {
    margin-top: 1.75rem;
    padding: 1.25rem;
    border-radius: var(--radius-lg);
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    display: flex;
    gap: 1.25rem;
  }

  .detail-poster {
    width: 150px;
    aspect-ratio: 2 / 3;
    border-radius: var(--radius-md);
    object-fit: cover;
    flex-shrink: 0;
  }

  .meta-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin-bottom: 0.75rem;
  }

  .pill.gold { color: var(--gold); }

  .tagline {
    margin: 0 0 0.5rem;
    font-style: italic;
    color: var(--text-muted);
  }

  .overview {
    margin: 0;
    color: var(--text-secondary);
  }

  .cast-section { margin-top: 2rem; }

  .cast-section h2 {
    margin: 0 0 0.85rem;
    font-size: 1.2rem;
  }

  .cast-strip {
    display: flex;
    gap: 0.85rem;
    overflow-x: auto;
    padding-bottom: 0.4rem;
    scrollbar-width: none;
  }

  .cast-strip::-webkit-scrollbar { display: none; }

  .cast-card {
    flex: 0 0 112px;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.8rem;
  }

  .avatar {
    width: 112px;
    aspect-ratio: 1;
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--bg-card);
    border: 1px solid var(--border);
    display: grid;
    place-items: center;
    font-weight: 700;
    color: var(--text-muted);
  }

  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .cast-card small {
    color: var(--text-muted);
    font-size: 0.74rem;
  }

  @media (max-width: 680px) {
    .details-card {
      flex-direction: column;
      padding: 1rem;
      gap: 0.9rem;
    }

    .detail-poster { width: 110px; }
    .cast-card { flex: 0 0 92px; }
    .avatar { width: 92px; }
  }
</style>
