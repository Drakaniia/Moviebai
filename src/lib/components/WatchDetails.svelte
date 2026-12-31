<script lang="ts">
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { appStore } from "#lib/state.svelte";
  import { REGION_OPTIONS, VALID_REGIONS } from "#lib/upcoming";
  import type { MediaDetail } from "#lib/types";

  let { detail }: { detail: MediaDetail } = $props();
  const tvMode = $derived(appStore.tvMode);
  const posterUrl = $derived(mediaImageUrl(detail.posterPath, "w342", "w185", tvMode, 150));
  const imdbHref = $derived(
    detail.imdbId && /^tt\d+$/.test(detail.imdbId)
      ? `https://www.imdb.com/title/${detail.imdbId}/`
      : null,
  );
  const countryLabel = (code: string) =>
    REGION_OPTIONS.find((r) => r.code === code)?.name ?? code;
  const personHref = (id: number, name: string) =>
    `/search?person=${id}&personName=${encodeURIComponent(name)}`;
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
      {#if detail.certification}
        <span class="pill cert">{detail.certification}</span>
      {/if}
      {#if imdbHref}
        <a
          class="pill imdb-link"
          href={imdbHref}
          target="_blank"
          rel="noopener noreferrer"
          title={detail.imdbId}
          aria-label={`Open ${detail.title} on IMDb (${detail.imdbId})`}
        >IMDb ↗</a>
      {:else if detail.imdbId}
        <span class="pill">{detail.imdbId}</span>
      {/if}
      {#each detail.genres as genre (genre.id)}
        <a class="pill link" href={`/search?type=${detail.mediaType}&genre=${genre.id}`}>{genre.name}</a>
      {/each}
      {#each detail.originCountries ?? [] as code (code)}
        {#if VALID_REGIONS.has(code)}
          <a class="pill link" href={`/search?country=${code}`}>{countryLabel(code)}</a>
        {:else}
          <span class="pill">{code}</span>
        {/if}
      {/each}
    </div>

    {#if detail.tagline}
      <p class="tagline">{detail.tagline}</p>
    {/if}
    <p class="overview">{detail.overview}</p>

    {#if (detail.crew ?? []).length > 0}
      <div class="meta-line">
        <span class="meta-label">Creators &amp; Crew</span>
        <div class="meta-links">
          {#each detail.crew ?? [] as member (member.id)}
            <a class="inline-link" href={personHref(member.id, member.name)}>
              {member.name} <small>({member.job})</small>
            </a>
          {/each}
        </div>
      </div>
    {/if}

    {#if (detail.productionCompanies ?? []).length > 0}
      <div class="meta-line">
        <span class="meta-label">Studios</span>
        <div class="meta-links">
          {#each detail.productionCompanies ?? [] as studio (studio.id)}
            <a class="pill link" href={`/search?company=${studio.id}`}>{studio.name}</a>
          {/each}
        </div>
      </div>
    {/if}
  </div>
</section>

{#if detail.cast.length > 0}
  <section class="cast-section">
    <h2>CAST</h2>
    <div class="cast-strip">
      {#each detail.cast as person (person.id)}
        {@const profileUrl = mediaImageUrl(person.profilePath, "w342", "w185", tvMode, 112)}
        <a class="cast-card" href={personHref(person.id, person.name)}>
          <div class="avatar">
            {#if profileUrl}
              <img
                src={profileUrl}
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
        </a>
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

  .pill.gold {
    color: var(--gold);
    font-variant-numeric: tabular-nums;
  }

  .pill.cert {
    border-color: var(--border-strong);
    color: var(--text);
    font-weight: 700;
  }

  .pill.imdb-link {
    background: #f5c518;
    border-color: #f5c518;
    color: #111;
    font-weight: 800;
    text-decoration: none;
    transition: filter 140ms ease;
  }

  .pill.imdb-link:hover { filter: brightness(1.06); }

  .pill.link {
    text-decoration: none;
    color: var(--text-secondary);
    transition: border-color 140ms ease, color 140ms ease;
  }

  .pill.link:hover {
    border-color: var(--cyan);
    color: var(--text);
  }

  .meta-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.75rem;
    margin-top: 0.85rem;
    font-size: 0.82rem;
  }

  .meta-label {
    color: var(--text-muted);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    font-size: 0.7rem;
  }

  .meta-links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.75rem;
    align-items: center;
  }

  .inline-link {
    color: var(--text);
    text-decoration: underline;
    text-decoration-color: rgba(148, 163, 184, 0.45);
    text-underline-offset: 3px;
    font-weight: 600;
    transition: color 140ms ease, text-decoration-color 140ms ease;
  }

  .inline-link small {
    color: var(--text-muted);
    font-weight: 400;
  }

  .inline-link:hover {
    color: var(--cyan);
    text-decoration-color: var(--cyan);
  }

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
    padding: 4px 4px 0.4rem;
    margin: -4px -4px 0;
    scrollbar-width: none;
  }

  .cast-strip::-webkit-scrollbar { display: none; }

  .cast-card {
    flex: 0 0 112px;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.8rem;
    color: inherit;
    text-decoration: none;
  }

  .cast-card strong {
    overflow-wrap: break-word;
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    transition: color 140ms ease;
  }

  .cast-card:hover strong { color: var(--cyan); }
  .cast-card:hover .avatar { border-color: var(--cyan); }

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
    transition: border-color 140ms ease;
  }

  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 20%;
  }

  .cast-card small {
    color: var(--text-muted);
    font-size: 0.74rem;
    overflow-wrap: break-word;
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  @media (max-width: 680px) {
    .details-card {
      flex-direction: column;
      padding: 1rem;
      gap: 0.9rem;
    }

    .detail-poster { width: 110px; }
    .pill.link, .pill.imdb-link { min-height: 44px; padding-inline: 0.8rem; }
    .inline-link { min-height: 44px; display: inline-flex; align-items: center; gap: 0.25rem; }
    .cast-card { flex: 0 0 92px; }
    .avatar { width: 92px; }
  }
</style>
