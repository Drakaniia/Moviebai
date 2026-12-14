<script lang="ts">
  import Hls from "hls.js";
  import { isAdUrl } from "$lib/adblock";
  import MovieDownload from "$lib/components/MovieDownload.svelte";
  import type { DownloadMovie } from "$lib/downloads.svelte";
  import { landscapeFullscreen } from "$lib/fullscreen";
  import { createMoviebaiHlsLoader } from "$lib/hls-loader";
  import { parseEmbedProgress } from "$lib/providers";
  import { isTauriRuntime } from "$lib/proxy";
  import { goto } from "$app/navigation";
  import { appStore } from "$lib/state.svelte";
  import { watchParty } from "$lib/watch-party.svelte";
  import PartyChat from "./PartyChat.svelte";
  import { fileToSubtitleTrack, loadSubtitleBlobUrl } from "$lib/subtitles";
  import type { StreamSource, SubtitleTrack } from "$lib/types";

  let {
    sources = [],
    poster = null,
    initialPosition = 0,
    loadingSources = false,
    hasNextEpisode = false,
    downloadMovie,
    offline = false,
    onProgress,
    onNextEpisode,
  }: {
    sources?: StreamSource[];
    poster?: string | null;
    initialPosition?: number;
    loadingSources?: boolean;
    hasNextEpisode?: boolean;
    downloadMovie?: DownloadMovie;
    offline?: boolean;
    onProgress?: (position: number, duration: number) => void;
    onNextEpisode?: () => void;
  } = $props();

  let videoEl = $state<HTMLVideoElement | null>(null);
  let selectedId = $state("");
  let errorMessage = $state("");
  let hlsLevels = $state<Array<{ index: number; label: string }>>([]);
  let currentLevel = $state(-1);

  let extraSubtitles = $state<SubtitleTrack[]>([]);
  let activeSubIndex = $state(-1);
  let resolvedSubUrl = $state<string | null>(null);
  let subError = $state("");

  let hlsInstance: Hls | null = null;
  let lastSavedTime = 0;
  let pendingBlobUrls: string[] = [];

  const adblockOn = $derived(appStore.settings.adblockEnabled);

  const allSources = $derived(sources);
  const activeSource = $derived(
    allSources.find((s) => s.id === selectedId) ?? allSources[0] ?? null,
  );
  const downloadSource = $derived(
    activeSource?.kind === "mp4" ? activeSource : allSources.find((source) => source.kind === "mp4"),
  );
  const allSubtitles = $derived([
    ...(activeSource?.subtitles ?? []),
    ...extraSubtitles,
  ]);

  const hasOtherServer = $derived(allSources.length > 1);
  const showServerPicker = $derived(appStore.settings.showServerPicker && hasOtherServer);
  const hasToolbarControls = $derived(
    showServerPicker ||
      hlsLevels.length > 1 ||
      Boolean(activeSource) ||
      Boolean(watchParty.role) ||
      (hasNextEpisode && Boolean(onNextEpisode)),
  );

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
    for (const url of pendingBlobUrls) {
      URL.revokeObjectURL(url);
    }
    pendingBlobUrls = [];
  }

  $effect(() => {
    const first = sources[0];
    if (first) {
      selectedId = first.id;
    } else if (!allSources.some((s) => s.id === selectedId)) {
      selectedId = allSources[0]?.id ?? "";
    }
  });

  $effect(() => {
    const src = activeSource;
    const el = videoEl;
    const useProxy = appStore.settings.useRustProxy;
    const adblock = appStore.settings.adblockEnabled;

    errorMessage = "";
    cleanupHls();

    if (!src || src.kind === "embed" || !el) return;

    const seekToInitial = () => {
      if (initialPosition > 5 && el.duration && initialPosition < el.duration - 10) {
        el.currentTime = initialPosition;
      }
    };

    if (src.kind === "hls") {
      const needsProxy =
        isTauriRuntime() &&
        (useProxy || Boolean(src.headers && Object.keys(src.headers).length > 0));

      if (Hls.isSupported()) {
        const config: Partial<Hls["config"]> = {
          enableWorker: true,
          lowLatencyMode: false,
        };
        if (needsProxy || adblock) {
          config.loader = createMoviebaiHlsLoader({
            useProxy: needsProxy,
            customHeaders: src.headers,
            adblockEnabled: adblock,
          }) as unknown as typeof Hls.DefaultConfig.loader;
        }
        const hls = new Hls(config);
        hlsInstance = hls;

        hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          hlsLevels = data.levels.map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`,
          }));
          currentLevel = -1;
          seekToInitial();
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            errorMessage = `Stream load failed (${data.details}). Try another server or toggle Rust Proxy in Settings.`;
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            errorMessage = `Playback error (${data.details}).`;
          }
        });

        hls.loadSource(src.url);
        hls.attachMedia(el);
      } else if (el.canPlayType("application/vnd.apple.mpegurl")) {
        if (adblock && isAdUrl(src.url)) {
          errorMessage = "Blocked ad stream URL. Try another server.";
          return;
        }
        el.src = src.url;
        el.addEventListener("loadedmetadata", seekToInitial, { once: true });
      } else {
        errorMessage = "HLS playback is not supported in this browser engine.";
      }
    } else {
      if (adblock && isAdUrl(src.url)) {
        errorMessage = "Blocked ad stream URL. Try another server.";
        return;
      }
      el.src = src.url;
      el.addEventListener("loadedmetadata", seekToInitial, { once: true });
    }

    return () => {
      cleanupHls();
    };
  });

  let joinCode = $state("");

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
    if (!src || src.kind !== "embed" || !onProgress) return;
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
      const now = Date.now();
      if (now - lastSavedTime < 5000) return;
      lastSavedTime = now;
      onProgress(parsed.position, parsed.duration);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  });

  $effect(() => {
    const href = watchParty.redirect;
    if (!href) return;
    watchParty.redirect = null;
    goto(href).catch(() => (watchParty.error = "Could not open the host's page."));
  });

  $effect(() => {
    const idx = activeSubIndex;
    const tracks = allSubtitles;
    const useProxy = appStore.settings.useRustProxy;
    const headers = activeSource?.headers;

    subError = "";
    resolvedSubUrl = null;
    if (idx < 0 || idx >= tracks.length) return;

    let cancelled = false;
    loadSubtitleBlobUrl(tracks[idx], useProxy, headers)
      .then((blobUrl) => {
        if (cancelled) return;
        if (!tracks[idx].url.startsWith("blob:")) {
          pendingBlobUrls.push(blobUrl);
        }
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
    return () => {
      cleanupHls();
      revokeTempBlobs();
    };
  });

  function setQuality(levelIndex: number) {
    currentLevel = levelIndex;
    if (hlsInstance) {
      hlsInstance.currentLevel = levelIndex;
    }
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
      activeSubIndex = (activeSource?.subtitles?.length ?? 0) + extraSubtitles.length - 1;
      subError = "";
    } catch {
      subError = "Failed to read subtitle file.";
    } finally {
      input.value = "";
    }
  }
</script>

<div class="player-shell">
  <div class="stage" use:landscapeFullscreen={Boolean(activeSource)}>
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
          ></iframe>
        {/key}
      {:else}
        <video
          bind:this={videoEl}
          controls
          playsinline
          poster={poster ?? undefined}
          ontimeupdate={handleTimeUpdate}
          onpause={handlePauseOrEnd}
          onended={() => {
            handlePauseOrEnd();
            if (hasNextEpisode && onNextEpisode) onNextEpisode();
          }}
          onerror={() => {
            errorMessage = offline
              ? "Could not play this offline copy. Try downloading it again."
              : "Video element failed to play this URL. Try another server.";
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
          <p>
            Check playback and proxy preferences in Profile.
          </p>
          <a href="/profile" class="btn btn-primary">
            Profile &amp; Settings
          </a>
        {/if}
      </div>
    {/if}
  </div>

  {#if errorMessage}
    <div class="notice error" role="alert">
      <span>{errorMessage}</span>
      {#if hasOtherServer}
        <button type="button" class="retry-btn" onclick={tryNextServer}>
          Try Next Server ›
        </button>
      {/if}
    </div>
  {/if}
  {#if subError}
    <div class="notice warn">{subError}</div>
  {/if}

  {#if !offline}
    {#if hasToolbarControls}
      <div class="toolbar">
        <div class="controls-right">
          {#if showServerPicker}
            <label class="select-wrap">
              <span>Server</span>
              <select
                value={activeSource?.id}
                onchange={(e) => {
                  selectedId = e.currentTarget.value;
                  errorMessage = "";
                }}
              >
                {#each allSources as src (src.id)}
                  <option value={src.id}>{src.label}</option>
                {/each}
              </select>
            </label>
          {/if}

          {#if hlsLevels.length > 1}
            <label class="select-wrap">
              <span>Quality</span>
              <select
                value={currentLevel}
                onchange={(e) => setQuality(Number(e.currentTarget.value))}
              >
                <option value={-1}>Auto</option>
                {#each hlsLevels as lvl (lvl.index)}
                  <option value={lvl.index}>{lvl.label}</option>
                {/each}
              </select>
            </label>
          {/if}

          {#if activeSource && activeSource.kind !== "embed"}
            <label class="select-wrap">
              <span>CC</span>
              <select
                value={activeSubIndex}
                onchange={(e) => (activeSubIndex = Number(e.currentTarget.value))}
              >
                <option value={-1}>Off</option>
                {#each allSubtitles as sub, idx (sub.url + idx)}
                  <option value={idx}>{sub.label}</option>
                {/each}
              </select>
            </label>

            <label class="file-btn">
              + .SRT/.VTT
              <input type="file" accept=".srt,.vtt,text/vtt" onchange={handleSubtitleFile} hidden />
            </label>
          {/if}

          {#if activeSource || watchParty.role}
            <div class="party">
              {#if watchParty.role}
                <span>
                  Party <strong>{watchParty.code}</strong>
                  {watchParty.role === "host" ? `(${watchParty.peers} joined)` : ""}
                  {#if activeSource?.kind === "embed"}
                    <small class="party-mode">· chat &amp; page sync</small>
                  {/if}
                </span>
                <button type="button" class="btn btn-secondary" onclick={() => watchParty.leave()}>
                  Leave
                </button>
              {:else}
                <button type="button" class="btn btn-secondary" onclick={() => watchParty.host()}>
                  Host party
                </button>
                <input
                  bind:value={joinCode}
                  maxlength="6"
                  placeholder="Code"
                  aria-label="Watch party code"
                />
                <button
                  type="button"
                  class="btn btn-secondary"
                  onclick={() => watchParty.join(joinCode)}
                >
                  Join
                </button>
              {/if}
              {#if watchParty.error}<span class="party-error">{watchParty.error}</span>{/if}
            </div>
          {/if}

          {#if hasNextEpisode && onNextEpisode}
            <button type="button" class="btn btn-secondary next-btn" onclick={onNextEpisode}>
              Next Ep ›
            </button>
          {/if}
        </div>
      </div>
    {/if}

    {#if watchParty.role}
      <PartyChat />
    {/if}
  {/if}

  {#if downloadMovie && isTauriRuntime()}
    <MovieDownload movie={downloadMovie} source={downloadSource} loading={loadingSources} />
  {/if}
</div>

<style>
  .player-shell {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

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

  video,
  iframe {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    border: none;
    display: block;
    background: #000;
  }

  iframe {
    background: transparent;
  }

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

  @keyframes stage-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .stage-empty h3 {
    margin: 0;
    color: var(--text);
  }

  .stage-empty p {
    margin: 0;
    max-width: 480px;
    font-size: 0.92rem;
  }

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

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.75rem;
    padding: 0.85rem 1rem;
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
    border: 1px solid var(--border);
  }

  .controls-right {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .select-wrap {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.82rem;
    color: var(--text-muted);
  }

  .select-wrap select {
    padding: 0.38rem 0.6rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg-card);
    color: var(--text);
  }

  .file-btn {
    display: inline-flex;
    align-items: center;
    padding: 0.4rem 0.72rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg-card);
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;
  }

  .file-btn:hover {
    border-color: var(--border-strong);
  }

  .party {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .party input {
    width: 5rem;
    text-transform: uppercase;
  }

  .party-error {
    color: var(--danger, #e5484d);
  }

  .party-mode {
    color: var(--text-muted);
    font-size: 0.76rem;
  }

  .next-btn {
    min-height: 34px;
    padding: 0.35rem 0.75rem;
    font-size: 0.82rem;
  }

  @media (max-width: 640px) {
    .toolbar {
      padding: 0.75rem;
      gap: 0.65rem;
    }

    .controls-right {
      width: 100%;
      gap: 0.45rem;
    }

    .select-wrap {
      flex: 1 1 130px;
    }

    .select-wrap select {
      width: 100%;
      min-height: 44px;
      font-size: 0.9rem;
    }

    .file-btn,
    .next-btn {
      min-height: 44px;
    }

  }
</style>
