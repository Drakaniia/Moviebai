<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import MediaRow from "#lib/components/MediaRow.svelte";
  import VideoPlayer from "#lib/components/VideoPlayer.svelte";
  import WatchDetails from "#lib/components/WatchDetails.svelte";
  import WatchEpisodes from "#lib/components/WatchEpisodes.svelte";
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { landscapeFullscreen } from "#lib/fullscreen";
  import { appStore } from "#lib/state.svelte";
  import { fetchMediaDetail, fetchSeasonEpisodes } from "#lib/tmdb";
  import { buildDownloadItem, loadOrderedStreams } from "#lib/watch-helpers";
  import type { OnlineSubtitleQuery } from "#lib/subtitles";
  import type { Episode, MediaDetail, MediaType, StreamSource } from "#lib/types";

  const tvMode = $derived(appStore.tvMode);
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
  const downloadItem = $derived(
    buildDownloadItem(detail, mediaId, selectedSeason, selectedEpisode, episodes, currentEpisodeIndex),
  );
  const subtitleQuery = $derived<OnlineSubtitleQuery | null>(
    detail?.imdbId
      ? { imdbId: detail.imdbId, mediaType: detail.mediaType, season: selectedSeason, episode: selectedEpisode }
      : null,
  );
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

    loadOrderedStreams({
      detail: d,
      season,
      episode,
      providers,
      useProxy,
      defaultServerId,
      party,
      tvMode,
    })
      .then((res) => {
        if (cancelled) return;
        streams = res.streams;
        providerErrors = res.errors;
        const saved = appStore.getProgress(d.id, d.mediaType);
        const sameEp = !saved || d.mediaType === "movie" || (saved.season === season && saved.episode === episode);
        if (res.streams[0]?.kind === "embed" && !(saved && sameEp)) recordProgress(0, 0);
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
    const url = new URL(page.url.href);
    url.searchParams.set("s", String(season));
    url.searchParams.set("e", String(episode));
    goto(url.pathname + url.search, { replace: true, reset: false });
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
  {#if !tvMode && detail && mediaImageUrl(detail.backdropPath || detail.posterPath, "w1280", "w780", false, 780)}
    <div
      class="watch-backdrop"
      style={`background-image: url("${mediaImageUrl(detail.backdropPath || detail.posterPath, "w1280", "w780", false, 780)}")`}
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
        {#if !tvMode}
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
        {/if}
      </div>

      {#if !tvMode && showTrailer && detail.trailerKey}
        <div class="trailer-wrap" use:landscapeFullscreen={{ active: true, tv: appStore.tvMode }}>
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
            poster={mediaImageUrl(detail.backdropPath || detail.posterPath, "w1280", "w780", tvMode, 780)}
            initialPosition={resumeSeconds}
            loadingSources={loadingStreams}
            {hasNextEpisode}
            downloadItem={tvMode ? undefined : downloadItem}
            {subtitleQuery}
            onProgress={recordProgress}
            onNextEpisode={playNextEpisode}
          />
        {/key}
      {/if}

      {#if !tvMode && providerErrors.length > 0}
        <div class="provider-warnings">
          {#each providerErrors as err}
            <span>{err.provider}: {err.message}</span>
          {/each}
        </div>
      {/if}

      {#if detail.mediaType === "tv" && detail.seasons.length > 0}
        <WatchEpisodes
          seasons={detail.seasons}
          {selectedSeason}
          {selectedEpisode}
          {episodes}
          loading={loadingEpisodes}
          error={episodesError}
          onSelect={selectEpisode}
        />
      {/if}

      <WatchDetails {detail} />

      {#if detail.recommendations.length > 0}
        <MediaRow title="More Like This" items={detail.recommendations} />
      {/if}
    {/if}
  </div>
</div>

<style>
  .watch-shell { position: relative; isolation: isolate; }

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

  .watch-page { padding-top: 1.25rem; padding-bottom: 2.5rem; }

  .loading {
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

  .back-link:hover { color: var(--text); }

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

  .header-actions { display: flex; gap: 0.55rem; }

  .trailer-wrap {
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-lg);
    overflow: hidden;
    background: #000;
    border: 1px solid var(--border);
  }

  .trailer-wrap iframe { width: 100%; height: 100%; border: none; }

  .provider-warnings {
    margin-top: 0.65rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    font-size: 0.8rem;
    color: #ffe299;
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

    .back-link {
      min-height: 44px;
      display: inline-flex;
      align-items: center;
    }
  }
</style>
