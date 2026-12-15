<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import MediaRow from "#lib/components/MediaRow.svelte";
  import VideoPlayer from "#lib/components/VideoPlayer.svelte";
  import { landscapeFullscreen } from "#lib/fullscreen";
  import {
    prioritizeDefaultServer,
    rankStreamsByHealth,
    resolveAllStreams,
  } from "#lib/providers";
  import { appStore } from "#lib/state.svelte";
  import { fetchMediaDetail, fetchSeasonEpisodes, tmdbImage } from "#lib/tmdb";
  import type { DownloadItem } from "#lib/downloads.svelte";
  import type { Episode, MediaDetail, MediaType, StreamSource } from "#lib/types";

  const mediaType = $derived<MediaType>(
    page.url.searchParams.get("type") === "tv" ? "tv" : "movie",
  );
  const mediaId = $derived(Number(page.url.searchParams.get("id") || 0));
  const hasExplicitEpisode = $derived(
    page.url.searchParams.has("s") || page.url.searchParams.has("e"),
  );
  const paramSeason = $derived(Math.max(1, Number(page.url.searchParams.get("s") || 1)));
  const paramEpisode = $derived(Math.max(1, Number(page.url.searchParams.get("e") || 1)));

  let detail = $state<MediaDetail | null>(null);
  let loading = $state(true);
  let error = $state("");

  let selectedSeason = $state(1);
  let selectedEpisode = $state(1);
  let episodes = $state<Episode[]>([]);
  let loadingEpisodes = $state(false);
  let episodesError = $state("");

  let streams = $state<StreamSource[]>([]);
  let providerErrors = $state<Array<{ provider: string; message: string }>>([]);
  let loadingStreams = $state(false);
  let showTrailer = $state(false);

  const inWatchlist = $derived(
    detail ? appStore.isInWatchlist(detail.id, detail.mediaType) : false,
  );
  const savedProgress = $derived(
    detail ? appStore.getProgress(detail.id, detail.mediaType) : undefined,
  );
  const resumeSeconds = $derived.by(() => {
    if (!savedProgress) return 0;
    if (
      mediaType === "tv" &&
      (savedProgress.season !== selectedSeason || savedProgress.episode !== selectedEpisode)
    ) {
      return 0;
    }
    return savedProgress.position;
  });
  const inParty = $derived(page.url.pathname === "/party");
  const currentEpisodeIndex = $derived(
    episodes.findIndex((ep) => ep.episodeNumber === selectedEpisode),
  );
  const downloadItem = $derived.by((): DownloadItem | undefined => {
    if (!detail || detail.id !== mediaId) return undefined;
    if (detail.mediaType === "movie") {
      const year = detail.releaseDate?.slice(0, 4);
      return {
        key: `movie-${detail.id}`,
        title: detail.title,
        fileName: year ? `${detail.title} (${year})` : detail.title,
        mediaType: "movie",
        tmdbId: detail.id,
        durationSeconds: detail.runtime ? detail.runtime * 60 : undefined,
      };
    }
    const code = `S${String(selectedSeason).padStart(2, "0")}E${String(selectedEpisode).padStart(2, "0")}`;
    const name = episodes[currentEpisodeIndex]?.name;
    const runtime = episodes[currentEpisodeIndex]?.runtime ?? detail.runtime;
    return {
      key: `tv-${detail.id}-s${selectedSeason}e${selectedEpisode}`,
      title: `${detail.title} ${code}`,
      fileName: name ? `${detail.title} ${code} - ${name}` : `${detail.title} ${code}`,
      mediaType: "tv",
      tmdbId: detail.id,
      season: selectedSeason,
      episode: selectedEpisode,
      durationSeconds: runtime ? runtime * 60 : undefined,
    };
  });
  const hasNextEpisode = $derived(
    mediaType === "tv" &&
      currentEpisodeIndex >= 0 &&
      currentEpisodeIndex < episodes.length - 1,
  );

  $effect(() => {
    const id = mediaId;
    const type = mediaType;
    const explicit = hasExplicitEpisode;
    const s = paramSeason;
    const e = paramEpisode;
    if (!explicit && type === "tv" && id) {
      const saved = untrack(() => appStore.getProgress(id, "tv"));
      if (saved?.season && saved?.episode) {
        selectedSeason = saved.season;
        selectedEpisode = saved.episode;
        return;
      }
    }
    selectedSeason = s;
    selectedEpisode = e;
  });

  $effect(() => {
    const id = mediaId;
    const type = mediaType;
    const key = appStore.apiKey;
    if (!id) {
      error = "Missing title ID.";
      loading = false;
      return;
    }

    let cancelled = false;
    loading = true;
    error = "";
    showTrailer = false;

    fetchMediaDetail(key, type, id)
      .then((res) => {
        if (cancelled) return;
        detail = res;
        window.scrollTo({ top: 0, behavior: "instant" });
      })
      .catch((err) => {
        if (cancelled) return;
        error = err instanceof Error ? err.message : "Could not load details";
      })
      .finally(() => {
        if (!cancelled) loading = false;
      });

    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const d = detail;
    const season = selectedSeason;
    const key = appStore.apiKey;
    if (!d || d.mediaType !== "tv") {
      episodes = [];
      return;
    }

    let cancelled = false;
    loadingEpisodes = true;
    episodesError = "";

    fetchSeasonEpisodes(key, d.id, season)
      .then((list) => {
        if (cancelled) return;
        episodes = list;
      })
      .catch((err) => {
        if (!cancelled) {
          episodes = [];
          episodesError = err instanceof Error ? err.message : "Could not load episodes";
        }
      })
      .finally(() => {
        if (!cancelled) loadingEpisodes = false;
      });

    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const d = detail;
    const season = selectedSeason;
    const episode = selectedEpisode;
    const providers = appStore.settings.providers;
    const useProxy = appStore.settings.useRustProxy;
    const defaultServerId = appStore.settings.defaultServerId?.trim() ?? "";
    const party = inParty;

    if (!d) return;

    let cancelled = false;
    loadingStreams = true;
    streams = [];

    resolveAllStreams(
      providers,
      {
        tmdbId: d.id,
        imdbId: d.imdbId,
        mediaType: d.mediaType,
        title: d.title,
        season: d.mediaType === "tv" ? season : undefined,
        episode: d.mediaType === "tv" ? episode : undefined,
      },
      useProxy,
      d.demoStreams ?? [],
    )
      .then(async (res) => {
        if (cancelled) return;
        // Default server first, the rest ordered by health ("automatic").
        const ranked = await rankStreamsByHealth(res.streams, useProxy, undefined, d.title);
        const preferred = prioritizeDefaultServer(ranked, defaultServerId);
        // Parties need a real <video> for play/pause sync; embeds (iframes) only sync the page.
        const ordered = party
          ? [...preferred.filter((s) => s.kind !== "embed"), ...preferred.filter((s) => s.kind === "embed")]
          : preferred;
        if (cancelled) return;
        streams = ordered;
        providerErrors = res.errors;
        // Embeds report no playback time, so mark the title as started for Continue Watching.
        const saved = appStore.getProgress(d.id, d.mediaType);
        const sameEp = !saved || d.mediaType === "movie" || (saved.season === season && saved.episode === episode);
        if (ordered[0]?.kind === "embed" && !(saved && sameEp)) recordProgress(0, 0);
      })
      .finally(() => {
        if (!cancelled) loadingStreams = false;
      });

    return () => {
      cancelled = true;
    };
  });

  function goBack() {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      goto("/");
    }
  }

  function selectEpisode(season: number, episode: number) {
    selectedSeason = season;
    selectedEpisode = episode;
    // Keep the current route and extra params (e.g. a party room) while switching episodes.
    const url = new URL(page.url.href);
    url.searchParams.set("s", String(season));
    url.searchParams.set("e", String(episode));
    goto(url.pathname + url.search, {
      replace: true,
      reset: false,
    });
  }

  function playNextEpisode() {
    if (!hasNextEpisode) return;
    const next = episodes[currentEpisodeIndex + 1];
    if (next) selectEpisode(selectedSeason, next.episodeNumber);
  }

  function recordProgress(position: number, duration: number) {
    if (!detail) return;
    appStore.saveProgress({
      id: detail.id,
      mediaType: detail.mediaType,
      title: detail.title,
      posterPath: detail.posterPath,
      backdropPath: detail.backdropPath,
      position,
      duration,
      season: detail.mediaType === "tv" ? selectedSeason : undefined,
      episode: detail.mediaType === "tv" ? selectedEpisode : undefined,
      updatedAt: Date.now(),
    });
  }
</script>

<div class="watch-shell">
  {#if detail && tmdbImage(detail.backdropPath || detail.posterPath, "w1280")}
    <div
      class="watch-backdrop"
      style={`background-image: url("${tmdbImage(detail.backdropPath || detail.posterPath, "w1280")}")`}
      aria-hidden="true"
    ></div>
  {/if}

  <div class="container watch-page">
    {#if loading && !detail}
      <p class="loading" role="status" aria-live="polite">Loading title...</p>
    {:else if error}
      <div class="empty-state">
        <h2>Could not load title</h2>
        <p>{error}</p>
        <a href="/" class="btn btn-primary">Back Home</a>
      </div>
    {:else if detail}
      <div class="watch-header">
        <div class="watch-title-block">
          <button type="button" class="back-link" onclick={goBack}>← Back</button>
          <h1>
            {detail.title}
            {#if detail.mediaType === "tv"}
              <span class="ep-badge">S{selectedSeason} · E{selectedEpisode}</span>
            {/if}
          </h1>
        </div>
        <div class="header-actions">
          {#if detail.trailerKey}
            <button
              type="button"
              class="btn btn-secondary"
              onclick={() => (showTrailer = !showTrailer)}
            >
              {showTrailer ? "Back to Player" : "▶ Trailer"}
            </button>
          {/if}
          <button
            type="button"
            class="btn btn-secondary"
            onclick={() => detail && appStore.toggleWatchlist(detail)}
          >
            {inWatchlist ? "♥ In My List" : "♡ My List"}
          </button>
        </div>
      </div>

      {#if showTrailer && detail.trailerKey}
        <div class="trailer-wrap" use:landscapeFullscreen={true}>
          <iframe
            src="https://www.youtube-nocookie.com/embed/{detail.trailerKey}?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3"
            title="{detail.title} Trailer"
            allow="autoplay; fullscreen; encrypted-media"
            referrerpolicy="strict-origin-when-cross-origin"
            allowfullscreen
          ></iframe>
        </div>
      {:else}
        {#key `${detail.mediaType}:${detail.id}`}
          <VideoPlayer
            sources={streams}
            poster={tmdbImage(detail.backdropPath || detail.posterPath, "w1280")}
            initialPosition={resumeSeconds}
            loadingSources={loadingStreams}
            {hasNextEpisode}
            {downloadItem}
            onProgress={recordProgress}
            onNextEpisode={playNextEpisode}
          />
        {/key}
      {/if}

      {#if providerErrors.length > 0}
        <div class="provider-warnings">
          {#each providerErrors as err}
            <span>{err.provider}: {err.message}</span>
          {/each}
        </div>
      {/if}

      {#if detail.mediaType === "tv" && detail.seasons.length > 0}
        <section class="episodes-section">
          <div class="season-bar">
            <h2>EPISODES</h2>
            <div class="season-pills">
              {#each detail.seasons as season (season.seasonNumber)}
                <button
                  type="button"
                  class:active={selectedSeason === season.seasonNumber}
                  onclick={() => selectEpisode(season.seasonNumber, 1)}
                >
                  {season.name}
                </button>
              {/each}
            </div>
          </div>

          {#if loadingEpisodes}
            <p class="muted" role="status" aria-live="polite">Loading episodes...</p>
          {:else if episodesError}
            <div class="empty-state">
              <p>{episodesError}</p>
            </div>
          {:else if episodes.length > 0}
            <div class="episode-grid">
              {#each episodes as ep (ep.id)}
                <button
                  type="button"
                  class="ep-card"
                  class:active={ep.episodeNumber === selectedEpisode}
                  onclick={() => selectEpisode(selectedSeason, ep.episodeNumber)}
                >
                  <div class="ep-still">
                    {#if tmdbImage(ep.stillPath, "w342")}
                      <img src={tmdbImage(ep.stillPath, "w342")} alt="" width="112" height="63" loading="lazy" />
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
      {/if}

      <section id="details" class="details-card">
        {#if tmdbImage(detail.posterPath, "w342")}
          <img
            class="detail-poster"
            src={tmdbImage(detail.posterPath, "w342")}
            alt={detail.title}
            width="150"
            height="225"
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
                  {#if tmdbImage(person.profilePath, "w342")}
                    <img src={tmdbImage(person.profilePath, "w342")} alt={person.name} width="112" height="112" loading="lazy" />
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

      {#if detail.recommendations.length > 0}
        <MediaRow title="More Like This" items={detail.recommendations} />
      {/if}
    {/if}
  </div>
</div>

<style>
  .watch-shell {
    position: relative;
    isolation: isolate;
  }

  .watch-backdrop {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 68vh;
    z-index: -1;
    background-size: cover;
    background-position: center 20%;
    opacity: 0.24;
    filter: blur(2px) saturate(1.1);
    mask-image: linear-gradient(180deg, #000 0%, rgba(0, 0, 0, 0.45) 58%, transparent 100%);
    pointer-events: none;
  }

  .watch-page {
    padding-top: 1.25rem;
    padding-bottom: 2.5rem;
  }

  .loading,
  .muted {
    color: var(--text-muted);
    padding-block: 2rem;
    text-align: center;
  }

  .watch-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.9rem;
  }

  .back-link {
    display: inline-block;
    border: 0;
    background: transparent;
    padding: 0;
    font-size: 0.84rem;
    color: var(--text-muted);
    margin-bottom: 0.25rem;
    cursor: pointer;
  }

  .back-link:hover {
    color: var(--text);
  }

  h1 {
    margin: 0;
    font-size: clamp(1.35rem, 2.8vw, 2rem);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
  }

  .ep-badge {
    font-size: 0.85rem;
    padding: 0.2rem 0.6rem;
    border-radius: 6px;
    background: rgba(91, 124, 255, 0.2);
    border: 1px solid rgba(91, 124, 255, 0.45);
    color: var(--text);
  }

  .header-actions {
    display: flex;
    gap: 0.55rem;
  }

  .trailer-wrap {
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-lg);
    overflow: hidden;
    background: #000;
    border: 1px solid var(--border);
  }

  .trailer-wrap iframe {
    width: 100%;
    height: 100%;
    border: none;
  }

  .provider-warnings {
    margin-top: 0.65rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    font-size: 0.8rem;
    color: #ffe299;
  }

  .episodes-section {
    margin-top: 1.75rem;
  }

  .season-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.9rem;
  }

  .season-bar h2,
  .cast-section h2 {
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

  .ep-info strong {
    font-size: 0.88rem;
  }

  .ep-info small {
    font-size: 0.74rem;
    color: var(--text-muted);
  }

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

  .cast-section {
    margin-top: 2rem;
  }

  .cast-section h2 {
    margin-bottom: 0.85rem;
  }

  .cast-strip {
    display: flex;
    gap: 0.85rem;
    overflow-x: auto;
    padding-bottom: 0.4rem;
    scrollbar-width: none;
  }

  .cast-strip::-webkit-scrollbar {
    display: none;
  }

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
    .watch-header {
      flex-direction: column;
      align-items: stretch;
      gap: 0.75rem;
    }

    .header-actions {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    }

    .episode-grid {
      grid-template-columns: 1fr;
    }

    .ep-still {
      flex: 0 0 100px;
    }

    .details-card {
      flex-direction: column;
      padding: 1rem;
      gap: 0.9rem;
    }

    .detail-poster {
      width: 110px;
    }

    .cast-card {
      flex: 0 0 92px;
    }

    .avatar {
      width: 92px;
    }

    .back-link,
    .season-pills button {
      min-height: 44px;
      display: inline-flex;
      align-items: center;
    }
  }
</style>
