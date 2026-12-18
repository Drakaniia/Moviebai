<script lang="ts">
  import type Hls from "hls.js";
  import DownloadButton from "#lib/components/DownloadButton.svelte";
  import PlayerToolbar from "#lib/components/PlayerToolbar.svelte";
  import type { DownloadItem } from "#lib/downloads.svelte";
  import { landscapeFullscreen } from "#lib/fullscreen";
  import { parseEmbedProgress, pickNextHealthySource } from "#lib/providers";
  import { toasts } from "#lib/components/ui/toast.svelte";
  import { isTauriRuntime } from "#lib/proxy";
  import { appStore } from "#lib/state.svelte";
  import { EmbedClock } from "#lib/embed-clock";
  import {
    fetchOnlineSubtitles,
    fileToSubtitleTrack,
    loadSubtitleVtt,
    parseVttCues,
    vttBlobUrl,
    type OnlineSubtitleQuery,
    type SubtitleCue,
  } from "#lib/subtitles";
  import { isAndroidTv, remoteKeys } from "#lib/tv";
  import type { StreamSource, SubtitleTrack } from "#lib/types";
  import { attachVideoSource, type HlsLevelInfo } from "#lib/video-attach";
  import { watchParty } from "#lib/watch-party.svelte";
  import PartyOverlay from "./PartyOverlay.svelte";
  import SubtitleOverlay from "./SubtitleOverlay.svelte";

  let {
    sources = [],
    poster = null,
    initialPosition = 0,
    loadingSources = false,
    hasNextEpisode = false,
    downloadItem,
    offline = false,
    subtitleQuery = null,
    onProgress,
    onNextEpisode,
  }: {
    sources?: StreamSource[];
    poster?: string | null;
    initialPosition?: number;
    loadingSources?: boolean;
    hasNextEpisode?: boolean;
    downloadItem?: DownloadItem;
    offline?: boolean;
    subtitleQuery?: OnlineSubtitleQuery | null;
    onProgress?: (position: number, duration: number) => void;
    onNextEpisode?: () => void;
  } = $props();

  let videoEl = $state<HTMLVideoElement | null>(null);
  let videoDuration = $state<number | undefined>(undefined);
  let selectedId = $state("");
  let errorMessage = $state("");
  let hlsLevels = $state<HlsLevelInfo[]>([]);
  let currentLevel = $state(-1);

  let onlineSubtitles = $state<SubtitleTrack[]>([]);
  let extraSubtitles = $state<SubtitleTrack[]>([]);
  let activeSubIndex = $state(-1);
  let resolvedSubUrl = $state<string | null>(null);
  let subError = $state("");
  let embedCues = $state<SubtitleCue[]>([]);
  const embedClock = new EmbedClock();
  let clockState = $state(embedClock.snapshot(0));

  let hlsInstance: Hls | null = null;
  let lastSavedTime = 0;
  let pendingBlobUrls: string[] = [];
  let failedIds = new Set<string>();
  let embedTimeoutId: ReturnType<typeof setTimeout> | null = null;

  const allSources = $derived(sources);
  const activeSource = $derived(
    allSources.find((s) => s.id === selectedId) ?? allSources[0] ?? null,
  );
  const allSubtitles = $derived([
    ...(activeSource?.subtitles ?? []),
    ...onlineSubtitles,
    ...extraSubtitles,
  ]);
  // Saved with downloads: the online track being watched, else the best preferred-language match.
  const onlineSubtitle = $derived.by(() => {
    const picked = allSubtitles[activeSubIndex];
    if (picked?.online) return picked.url;
    return onlineSubtitles.find((t) => t.lang === appStore.settings.subtitleLanguage)?.url ?? null;
  });
  const hasOtherServer = $derived(allSources.length > 1);
  const showServerPicker = $derived(appStore.settings.showServerPicker && hasOtherServer);
  const hasToolbarControls = $derived(
    showServerPicker ||
      hlsLevels.length > 1 ||
      Boolean(activeSource) ||
      (hasNextEpisode && Boolean(onNextEpisode)),
  );

  function clearEmbedTimeout() {
    if (embedTimeoutId !== null) {
      clearTimeout(embedTimeoutId);
      embedTimeoutId = null;
    }
  }

  function handleSourceFailure(reason: string) {
    clearEmbedTimeout();
    const current = activeSource;
    if (offline || !current) {
      errorMessage = reason;
      return;
    }
    if (failedIds.has(current.id)) return;
    failedIds.add(current.id);
    const next = pickNextHealthySource(allSources, failedIds);
    if (next) {
      selectedId = next.id;
      errorMessage = "";
      toasts.show(`${current.label} failed — switched to ${next.label}`, "info");
      return;
    }
    errorMessage = allSources.length > 1 ? `All servers failed. ${reason}` : reason;
  }

  function tryNextServer() {
    if (allSources.length <= 1) return;
    const idx = allSources.findIndex((s) => s.id === activeSource?.id);
    const next = allSources[(idx + 1) % allSources.length];
    if (next) {
      selectedId = next.id;
      errorMessage = "";
    }
  }

  function cleanupHls() {
    if (hlsInstance) {
      hlsInstance.destroy();
      hlsInstance = null;
    }
    hlsLevels = [];
    currentLevel = -1;
  }

  function revokeTempBlobs() {
    for (const url of pendingBlobUrls) URL.revokeObjectURL(url);
    pendingBlobUrls = [];
  }

  $effect(() => {
    failedIds = new Set();
    errorMessage = "";
    const first = sources[0];
    if (first) selectedId = first.id;
    else if (!allSources.some((s) => s.id === selectedId)) selectedId = allSources[0]?.id ?? "";
  });

  $effect(() => {
    const src = activeSource;
    clearEmbedTimeout();
    if (!src || src.kind !== "embed" || offline) return;
    const ms = src.healthTier === 4 ? 5000 : 10_000;
    embedTimeoutId = setTimeout(() => {
      handleSourceFailure(`${src.label} timed out loading.`);
    }, ms);
    return clearEmbedTimeout;
  });

  $effect(() => {
    const src = activeSource;
    const el = videoEl;
    const useProxy = appStore.settings.useRustProxy;
    const adblock = appStore.settings.adblockEnabled;
    const quality = appStore.settings.defaultPlaybackQuality;

    errorMessage = "";
    videoDuration = undefined;
    cleanupHls();

    if (!src || src.kind === "embed" || !el) return;

    const attached = attachVideoSource(
      el,
      src,
      { initialPosition, useProxy, adblock, quality },
      {
        onLevels: (levels) => {
          hlsLevels = levels;
          currentLevel = -1;
        },
        onError: (msg) => {
          handleSourceFailure(msg);
        },
      },
    );
    hlsInstance = attached.hls;

    return () => {
      attached.destroy();
      cleanupHls();
    };
  });

  $effect(() => {
    if (videoEl && (activeSource?.kind === "hls" || activeSource?.kind === "mp4")) {
      return watchParty.attach(videoEl);
    }
    if (activeSource?.kind === "embed" && watchParty.role === "host") {
      void activeSource.url;
      watchParty.syncPage();
    }
  });

  $effect(() => {
    const src = activeSource;
    embedClock.reset();
    if (!src || src.kind !== "embed") return;
    let expectedOrigin = "";
    try {
      expectedOrigin = new URL(src.url).origin;
    } catch {
      return;
    }
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== expectedOrigin) return;
      const parsed = parseEmbedProgress(event.data);
      if (!parsed) return;
      embedClock.observe(parsed.position, performance.now());
      const now = Date.now();
      if (!onProgress || now - lastSavedTime < 5000) return;
      lastSavedTime = now;
      onProgress(parsed.position, parsed.duration);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  });

  $effect(() => {
    const idx = activeSubIndex;
    const tracks = allSubtitles;
    const useProxy = appStore.settings.useRustProxy;
    const headers = activeSource?.headers;

    const embed = activeSource?.kind === "embed";

    subError = "";
    resolvedSubUrl = null;
    embedCues = [];
    if (idx < 0 || idx >= tracks.length) return;

    let cancelled = false;
    loadSubtitleVtt(tracks[idx], useProxy, tracks[idx].online ? undefined : headers)
      .then((vtt) => {
        if (cancelled) return;
        if (embed) {
          embedCues = parseVttCues(vtt);
          if (!embedCues.length) subError = "This subtitle file has no readable lines. Pick another one.";
          return;
        }
        const blobUrl = vttBlobUrl(vtt);
        pendingBlobUrls.push(blobUrl);
        resolvedSubUrl = blobUrl;
      })
      .catch((err) => {
        if (cancelled) return;
        subError = err instanceof Error ? err.message : "Could not load subtitle track";
      });

    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const query = offline ? null : subtitleQuery;
    const preferred = appStore.settings.subtitleLanguage ?? "";
    const useProxy = appStore.settings.useRustProxy;
    onlineSubtitles = [];
    if (!query) return;
    let cancelled = false;
    fetchOnlineSubtitles(query, preferred, useProxy)
      .then((tracks) => {
        if (cancelled) return;
        onlineSubtitles = tracks;
        // Auto-load only when nothing is picked yet; online tracks sit right after the server's.
        if (preferred && activeSubIndex < 0 && tracks[0]?.lang === preferred) {
          activeSubIndex = activeSource?.subtitles?.length ?? 0;
        }
      })
      .catch(() => {
        // Online subtitles are an extra; server and local tracks still work without them.
      });
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    if (activeSource?.kind !== "embed" || !embedCues.length) return;
    const tick = () => (clockState = embedClock.snapshot(performance.now()));
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  });

  $effect(() => () => {
    cleanupHls();
    revokeTempBlobs();
  });

  function setQuality(levelIndex: number) {
    currentLevel = levelIndex;
    if (hlsInstance) hlsInstance.currentLevel = levelIndex;
  }

  function handleTimeUpdate() {
    if (!videoEl || !onProgress) return;
    const now = Date.now();
    if (now - lastSavedTime < 5000) return;
    if (!Number.isFinite(videoEl.duration) || videoEl.duration <= 0) return;
    lastSavedTime = now;
    onProgress(videoEl.currentTime, videoEl.duration);
  }

  function handlePauseOrEnd() {
    if (!videoEl || !onProgress) return;
    if (!Number.isFinite(videoEl.duration) || videoEl.duration <= 0) return;
    onProgress(videoEl.currentTime, videoEl.duration);
  }

  async function handleSubtitleFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const track = await fileToSubtitleTrack(file);
      pendingBlobUrls.push(track.url);
      extraSubtitles = [...extraSubtitles, track];
      activeSubIndex = allSubtitles.length - 1;
      subError = "";
    } catch {
      subError = "Failed to read subtitle file.";
    } finally {
      input.value = "";
    }
  }
</script>

<div class="player-shell">
  <div class="stage" use:landscapeFullscreen={{ active: Boolean(activeSource), tv: appStore.tvMode }}>
    {#if poster}
      <img class="stage-poster" src={poster} alt="" width="1280" height="720" aria-hidden="true" />
    {/if}
    {#if activeSource}
      {#if activeSource.kind === "embed"}
        {#key `${activeSource.id}:${activeSource.url}`}
          <iframe
            src={activeSource.url}
            title={activeSource.label}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            referrerpolicy="no-referrer"
            allowfullscreen
            onload={clearEmbedTimeout}
            onerror={() => handleSourceFailure(`${activeSource.label} failed to load.`)}
          ></iframe>
        {/key}
      {:else}
        <video
          bind:this={videoEl}
          use:remoteKeys={appStore.tvMode}
          controls
          playsinline
          poster={poster ?? undefined}
          ondurationchange={() => {
            videoDuration =
              videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 0
                ? videoEl.duration
                : undefined;
          }}
          ontimeupdate={handleTimeUpdate}
          onpause={handlePauseOrEnd}
          onended={() => {
            handlePauseOrEnd();
            if (hasNextEpisode && onNextEpisode) onNextEpisode();
          }}
          onerror={() => {
            handleSourceFailure(
              offline
                ? "Could not play this offline copy. Try downloading it again."
                : "Video element failed to play this URL. Try another server.",
            );
          }}
        >
          {#if resolvedSubUrl}
            <track
              kind="subtitles"
              src={resolvedSubUrl}
              srclang={allSubtitles[activeSubIndex]?.lang || "en"}
              label={allSubtitles[activeSubIndex]?.label || "Subtitles"}
              default
            />
          {/if}
        </video>
      {/if}
    {:else}
      <div class="stage-empty" class:loading={loadingSources}>
        {#if loadingSources}
          <div class="stage-spinner" role="status" aria-label="Loading stream"></div>
        {:else}
          <h3>No stream source configured yet</h3>
          <p>Check playback and proxy preferences in Profile.</p>
          <a href="/profile" class="btn btn-primary">Profile &amp; Settings</a>
        {/if}
      </div>
    {/if}
    {#if activeSource?.kind === "embed" && embedCues.length}
      <SubtitleOverlay cues={embedCues} time={clockState.time} />
    {/if}
    {#if watchParty.role}
      <PartyOverlay />
    {/if}
  </div>

  {#if errorMessage}
    <div class="notice error" role="alert">
      <span>{errorMessage}</span>
      {#if hasOtherServer}
        <button type="button" class="retry-btn" onclick={tryNextServer}>Try Next Server ›</button>
      {/if}
    </div>
  {/if}
  {#if subError}
    <div class="notice warn">{subError}</div>
  {/if}

  {#if !offline && hasToolbarControls}
    <PlayerToolbar
      {allSources}
      {activeSource}
      {showServerPicker}
      {hlsLevels}
      {currentLevel}
      {allSubtitles}
      {activeSubIndex}
      showSubtitles={appStore.settings.showSubtitleControls !== false}
      {hasNextEpisode}
      onSelectSource={(id) => { failedIds.delete(id); selectedId = id; errorMessage = ""; }}
      onSelectQuality={setQuality}
      onSelectSubtitle={(idx) => (activeSubIndex = idx)}
      onSubtitleFile={handleSubtitleFile}
      {onNextEpisode}
    />
  {/if}

  {#if downloadItem && isTauriRuntime() && !isAndroidTv()}
    <DownloadButton item={downloadItem} source={activeSource} duration={videoDuration} {onlineSubtitle} />
  {/if}
</div>

<style>
  .player-shell { display: flex; flex-direction: column; gap: 0.75rem; }

  .stage {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #040508;
    border-radius: var(--radius-lg);
    overflow: hidden;
    border: 1px solid var(--border);
  }

  .stage-poster {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
  }

  video, iframe {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    border: none;
    display: block;
    background: #000;
  }

  iframe { background: transparent; }

  .stage-empty {
    position: relative;
    z-index: 1;
    height: 100%;
    padding: 2rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 0.75rem;
    color: var(--text-muted);
    background: radial-gradient(circle at top, rgba(23, 29, 46, 0.88), rgba(7, 9, 14, 0.92) 70%);
  }

  .stage-empty.loading {
    background: radial-gradient(circle at center, rgba(7, 9, 14, 0.25), rgba(7, 9, 14, 0.65) 80%);
  }

  .stage-spinner {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 3px solid rgba(255, 255, 255, 0.22);
    border-top-color: #fff;
    animation: stage-spin 0.8s linear infinite;
  }

  @keyframes stage-spin { to { transform: rotate(360deg); } }

  .stage-empty h3 { margin: 0; color: var(--text); }
  .stage-empty p { margin: 0; max-width: 480px; font-size: 0.92rem; }

  .notice {
    padding: 0.65rem 0.9rem;
    border-radius: var(--radius-sm);
    font-size: 0.86rem;
    border: 1px solid;
  }

  .notice.error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    background: rgba(229, 57, 53, 0.14);
    border-color: rgba(229, 57, 53, 0.4);
    color: #ffb4b2;
  }

  .retry-btn {
    border: 1px solid rgba(255, 180, 178, 0.45);
    background: rgba(229, 57, 53, 0.25);
    color: #fff;
    padding: 0.28rem 0.65rem;
    border-radius: 6px;
    font-size: 0.8rem;
    font-weight: 600;
  }

  .notice.warn {
    background: rgba(245, 181, 10, 0.12);
    border-color: rgba(245, 181, 10, 0.35);
    color: #ffe299;
  }
</style>
