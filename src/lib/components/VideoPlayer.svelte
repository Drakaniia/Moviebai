<script lang="ts">
  import Hls from "hls.js";
  import { isAdUrl } from "$lib/adblock";
  import { createMoviebaiHlsLoader } from "$lib/hls-loader";
  import { detectStreamKind, isHttpUrl } from "$lib/providers";
  import { isTauriRuntime } from "$lib/proxy";
  import { appStore } from "$lib/state.svelte";
  import { fileToSubtitleTrack, loadSubtitleBlobUrl } from "$lib/subtitles";
  import type { StreamSource, SubtitleTrack } from "$lib/types";

  let {
    sources = [],
    poster = null,
    initialPosition = 0,
    loadingSources = false,
    hasNextEpisode = false,
    onProgress,
    onNextEpisode,
  }: {
    sources?: StreamSource[];
    poster?: string | null;
    initialPosition?: number;
    loadingSources?: boolean;
    hasNextEpisode?: boolean;
    onProgress?: (position: number, duration: number) => void;
    onNextEpisode?: () => void;
  } = $props();

  let videoEl = $state<HTMLVideoElement | null>(null);
  let customUrl = $state("");
  let customSources = $state<StreamSource[]>([]);
  let selectedId = $state("");
  let errorMessage = $state("");
  let hlsLevels = $state<Array<{ index: number; label: string }>>([]);
  let currentLevel = $state(-1);

  let extraSubtitles = $state<SubtitleTrack[]>([]);
  let activeSubIndex = $state(-1);
  let resolvedSubUrl = $state<string | null>(null);
  let subError = $state("");

  let serverMenuOpen = $state(false);
  let serverPickerEl = $state<HTMLDivElement | null>(null);
  let serverTriggerEl = $state<HTMLButtonElement | null>(null);
  let serverListEl = $state<HTMLDivElement | null>(null);

  let hlsInstance: Hls | null = null;
  let lastSavedTime = 0;
  let pendingBlobUrls: string[] = [];
  let hlsBlockedCount = $state(0);

  const adblockOn = $derived(appStore.settings.adblockEnabled);

  function toggleAdblock() {
    appStore.updateSettings({
      ...appStore.settings,
      adblockEnabled: !appStore.settings.adblockEnabled,
    });
  }

  const allSources = $derived([...sources, ...customSources]);
  const activeSource = $derived(
    allSources.find((s) => s.id === selectedId) ?? allSources[0] ?? null,
  );
  const activeServerIndex = $derived(
    activeSource ? allSources.findIndex((s) => s.id === activeSource.id) : -1,
  );
  const allSubtitles = $derived([
    ...(activeSource?.subtitles ?? []),
    ...extraSubtitles,
  ]);

  const hasOtherServer = $derived(allSources.length > 1);

  function selectServer(id: string) {
    selectedId = id;
    errorMessage = "";
    serverMenuOpen = false;
    serverTriggerEl?.focus();
  }

  function closeServerMenu(restoreFocus = false) {
    serverMenuOpen = false;
    if (restoreFocus) {
      serverTriggerEl?.focus();
    }
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    if (serverMenuOpen && e.key === "Escape") {
      e.preventDefault();
      closeServerMenu(true);
    }
  }

  function handleWindowPointerDown(e: PointerEvent) {
    if (serverMenuOpen && serverPickerEl && !serverPickerEl.contains(e.target as Node)) {
      closeServerMenu(false);
    }
  }

  function handleListKeydown(e: KeyboardEvent) {
    if (!serverListEl) return;
    const options = Array.from(
      serverListEl.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    );
    if (options.length === 0) return;

    const currentIdx = options.indexOf(document.activeElement as HTMLButtonElement);
    let nextIdx = -1;

    if (e.key === "ArrowDown") {
      nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % options.length;
    } else if (e.key === "ArrowUp") {
      nextIdx = currentIdx <= 0 ? options.length - 1 : currentIdx - 1;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = options.length - 1;
    }

    if (nextIdx >= 0) {
      e.preventDefault();
      options[nextIdx]?.focus();
    }
  }

  $effect(() => {
    if (!serverMenuOpen || !serverListEl) return;
    const activeOption = serverListEl.querySelector<HTMLElement>('[aria-selected="true"]');
    activeOption?.scrollIntoView({ block: "nearest" });
  });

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
    hlsBlockedCount = 0;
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
            onAdBlocked: (n) => {
              hlsBlockedCount += n;
            },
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
          hlsBlockedCount += 1;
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
        hlsBlockedCount += 1;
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

  function addCustomUrl(event: SubmitEvent) {
    event.preventDefault();
    const raw = customUrl.trim();
    if (!isHttpUrl(raw)) {
      errorMessage = "Enter a valid http:// or https:// stream or embed URL.";
      return;
    }
    const kind = detectStreamKind(raw);
    const id = `custom-${Date.now()}`;
    const entry: StreamSource = {
      id,
      label: `Direct ${kind.toUpperCase()}`,
      provider: "Manual URL",
      url: raw,
      kind,
    };
    customSources = [...customSources, entry];
    selectedId = id;
    customUrl = "";
    errorMessage = "";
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

<svelte:window onkeydown={handleWindowKeydown} onpointerdown={handleWindowPointerDown} />

<div class="player-shell">
  <div class="stage">
    {#if poster}
      <img class="stage-poster" src={poster} alt="" width="1280" height="720" aria-hidden="true" />
    {/if}
    {#if activeSource}
      {#if activeSource.kind === "embed"}
        {#key `${activeSource.id}:${activeSource.url}:${adblockOn}`}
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
            errorMessage = "Video element failed to play this URL. Try another server.";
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
            Paste an HLS (<code>.m3u8</code>), MP4, or embed URL below, or check playback and proxy
            preferences in Profile.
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

  <div class="toolbar">
    <div class="servers">
      <span class="toolbar-label" id="server-picker-label">Server</span>
      {#if allSources.length === 0}
        <span class="muted">None available</span>
        <a href="/profile" class="server-action-btn">
          Settings
        </a>
      {:else}
        <div class="server-picker" bind:this={serverPickerEl}>
          <button
            bind:this={serverTriggerEl}
            type="button"
            class="server-trigger"
            aria-labelledby="server-picker-label"
            aria-haspopup="listbox"
            aria-expanded={serverMenuOpen}
            aria-controls="server-listbox"
            onclick={() => (serverMenuOpen = !serverMenuOpen)}
          >
            <span class="server-trigger-name">
              {activeSource?.label ?? "Select server"}
            </span>
            <span class="server-trigger-meta">
              <small>{activeSource?.quality || activeSource?.kind.toUpperCase()}</small>
              <span class="server-count">{activeServerIndex + 1}/{allSources.length}</span>
              <svg class="chevron" class:open={serverMenuOpen} viewBox="0 0 16 16" aria-hidden="true">
                <path
                  d="M4 6l4 4 4-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </span>
          </button>

          {#if serverMenuOpen}
            <div
              class="server-backdrop"
              aria-hidden="true"
              onclick={() => closeServerMenu(false)}
            ></div>
            <div
              id="server-listbox"
              class="server-popover"
              role="dialog"
              aria-label="Choose server"
            >
              <div class="server-popover-head">
                <span class="server-popover-title">
                  Servers <span class="server-popover-count">({allSources.length})</span>
                </span>
                <button
                  type="button"
                  class="server-close-btn"
                  aria-label="Close server list"
                  onclick={() => closeServerMenu(true)}
                >
                  Done
                </button>
              </div>

              <div
                class="server-list"
                role="listbox"
                tabindex="-1"
                aria-labelledby="server-picker-label"
                bind:this={serverListEl}
                onkeydown={handleListKeydown}
              >
                {#each allSources as src, i (src.id)}
                  {@const isActive = activeSource?.id === src.id}
                  <button
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    class="server-option"
                    class:active={isActive}
                    onclick={() => selectServer(src.id)}
                  >
                    <span class="server-option-main">
                      <span class="server-option-index">{i + 1}</span>
                      <span class="server-option-label">{src.label}</span>
                    </span>
                    <span class="server-option-meta">
                      <small>{src.quality || src.kind.toUpperCase()}</small>
                      {#if isActive}
                        <svg class="check-icon" viewBox="0 0 16 16" aria-hidden="true">
                          <path
                            d="M3.5 8.5l3 3 6-6.5"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </svg>
                      {/if}
                    </span>
                  </button>
                {/each}
              </div>

              <div class="server-popover-foot">
                <a
                  href="/profile"
                  class="server-manage-btn"
                  onclick={() => closeServerMenu(false)}
                >
                  Playback Settings
                </a>
              </div>
            </div>
          {/if}
        </div>

        {#if hasOtherServer}
          <button type="button" class="server-action-btn" onclick={tryNextServer}>
            Try Next ›
          </button>
        {/if}
      {/if}
    </div>

    <div class="controls-right">
      <button
        type="button"
        class="shield-btn"
        class:active={adblockOn}
        aria-pressed={adblockOn}
        title={adblockOn ? "Built-in Adblocker is ON (click to disable)" : "Built-in Adblocker is OFF (click to enable)"}
        onclick={toggleAdblock}
      >
        <svg class="shield-icon" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M8 1.5l5 2v4.3c0 3.3-2.1 6.1-5 7.2-2.9-1.1-5-3.9-5-7.2V3.5l5-2z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
        </svg>
        <span>
          {adblockOn ? (hlsBlockedCount > 0 ? `Shield (${hlsBlockedCount})` : "Shield On") : "Shield Off"}
        </span>
      </button>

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

      {#if hasNextEpisode && onNextEpisode}
        <button type="button" class="btn btn-secondary next-btn" onclick={onNextEpisode}>
          Next Ep ›
        </button>
      {/if}
    </div>
  </div>

  <form class="manual-bar" onsubmit={addCustomUrl}>
    <input
      type="url"
      bind:value={customUrl}
      placeholder="Paste direct .m3u8, .mp4, or embed URL to play immediately..."
      aria-label="Direct stream URL"
    />
    <button type="submit" class="btn btn-secondary">Load URL</button>
  </form>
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

  :global(html.light-mode) .notice.error {
    background: rgba(220, 38, 38, 0.1);
    border-color: rgba(220, 38, 38, 0.35);
    color: #991b1b;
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

  :global(html.light-mode) .retry-btn {
    border-color: rgba(153, 27, 27, 0.35);
    background: rgba(220, 38, 38, 0.16);
    color: #7f1d1d;
  }

  .notice.warn {
    background: rgba(245, 181, 10, 0.12);
    border-color: rgba(245, 181, 10, 0.35);
    color: #ffe299;
  }

  :global(html.light-mode) .notice.warn {
    background: rgba(217, 119, 6, 0.1);
    border-color: rgba(217, 119, 6, 0.35);
    color: #92400e;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.85rem 1rem;
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
    border: 1px solid var(--border);
  }

  .servers {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .toolbar-label {
    font-size: 0.76rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    font-weight: 700;
  }

  .muted {
    font-size: 0.85rem;
    color: var(--text-muted);
  }

  .server-picker {
    position: relative;
    min-width: 0;
  }

  .server-trigger {
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    min-height: 38px;
    max-width: min(320px, 100%);
    padding: 0.42rem 0.75rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--bg-card);
    color: var(--text);
    font-size: 0.84rem;
    font-weight: 600;
    transition: border-color 140ms ease, background-color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .server-trigger:active,
  .server-action-btn:active,
  .server-option:active,
  .server-manage-btn:active {
    transform: scale(0.97);
  }

  .server-trigger-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .server-trigger-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    flex-shrink: 0;
  }

  .server-trigger-meta small,
  .server-option-meta small {
    font-size: 0.68rem;
    padding: 0.1rem 0.36rem;
    border-radius: 4px;
    background: var(--bg-surface);
    color: var(--text-muted);
    font-weight: 700;
    letter-spacing: 0.03em;
  }

  .server-count {
    font-size: 0.74rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .chevron {
    width: 15px;
    height: 15px;
    color: var(--text-muted);
    transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .chevron.open {
    transform: rotate(180deg);
  }

  .server-action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 38px;
    padding: 0.42rem 0.75rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: transparent;
    color: var(--text-muted);
    font-size: 0.82rem;
    font-weight: 600;
    transition: color 140ms ease, border-color 140ms ease, background-color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .server-backdrop {
    display: none;
  }

  .server-popover {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 60;
    width: min(340px, calc(100vw - 2rem));
    background: var(--bg-elevated);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55);
    overflow: hidden;
    transform-origin: top left;
    animation: popoverIn 160ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  @keyframes popoverIn {
    from {
      opacity: 0;
      transform: scale(0.97) translateY(-4px);
    }
    to {
      opacity: 1;
      transform: scale(1) translateY(0);
    }
  }

  .server-popover-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.65rem 0.85rem;
    border-bottom: 1px solid var(--border);
  }

  .server-popover-title {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text);
  }

  .server-popover-count {
    color: var(--text-muted);
    font-weight: 600;
  }

  .server-close-btn {
    display: none;
  }

  .server-list {
    max-height: 290px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0.35rem;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .server-option {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    min-height: 40px;
    padding: 0.45rem 0.65rem;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font-size: 0.84rem;
    font-weight: 500;
    text-align: left;
    transition: background-color 120ms ease, border-color 120ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .server-option-main {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }

  .server-option-index {
    flex-shrink: 0;
    width: 1.5rem;
    font-size: 0.74rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .server-option-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .server-option-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    flex-shrink: 0;
  }

  .server-option.active {
    background: rgba(91, 124, 255, 0.16);
    border-color: rgba(91, 124, 255, 0.45);
    color: var(--text);
    font-weight: 600;
  }

  .server-option.active .server-option-index {
    color: var(--accent);
  }

  .server-option.active small {
    background: rgba(91, 124, 255, 0.22);
    color: var(--text);
  }

  .check-icon {
    width: 15px;
    height: 15px;
    color: var(--accent);
  }

  .server-popover-foot {
    padding: 0.4rem;
    border-top: 1px solid var(--border);
    background: rgba(255, 255, 255, 0.02);
  }

  .server-manage-btn {
    width: 100%;
    min-height: 36px;
    padding: 0.45rem 0.65rem;
    border-radius: var(--radius-sm);
    border: 1px dashed var(--border-strong);
    background: transparent;
    color: var(--text-muted);
    font-size: 0.8rem;
    font-weight: 600;
    text-align: center;
    transition: color 120ms ease, border-color 120ms ease, background-color 120ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  @media (hover: hover) and (pointer: fine) {
    .server-trigger:hover {
      border-color: var(--border-strong);
      background: var(--bg-surface);
    }

    .server-action-btn:hover {
      color: var(--text);
      border-color: var(--border-strong);
      background: var(--bg-surface);
    }

    .server-option:hover {
      background: var(--bg-surface);
    }

    .server-option.active:hover {
      background: rgba(91, 124, 255, 0.22);
    }

    .server-manage-btn:hover {
      color: var(--text);
      border-color: var(--border-strong);
      background: var(--bg-surface);
    }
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

  .next-btn {
    min-height: 34px;
    padding: 0.35rem 0.75rem;
    font-size: 0.82rem;
  }

  .shield-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 34px;
    padding: 0.35rem 0.7rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg-card);
    color: var(--text-muted);
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;
    transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
  }

  .shield-btn:hover {
    border-color: var(--border-strong);
    color: var(--text);
  }

  .shield-btn.active {
    border-color: rgba(74, 222, 128, 0.45);
    background: rgba(74, 222, 128, 0.12);
    color: #86efac;
  }

  :global(html.light-mode) .shield-btn.active {
    border-color: rgba(21, 128, 61, 0.45);
    background: rgba(21, 128, 61, 0.1);
    color: #15803d;
  }

  .shield-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }

  .manual-bar {
    display: flex;
    gap: 0.55rem;
  }

  .manual-bar input {
    flex: 1;
    min-width: 0;
    padding: 0.55rem 0.85rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg-elevated);
    font-size: 0.88rem;
  }

  @media (max-width: 640px) {
    .servers {
      width: 100%;
    }

    .server-picker {
      flex: 1 1 180px;
    }

    .server-trigger {
      width: 100%;
      max-width: none;
      min-height: 44px;
    }

    .server-action-btn {
      min-height: 44px;
    }

    .server-backdrop {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 59;
      background: rgba(0, 0, 0, 0.62);
      animation: fadeIn 180ms ease-out;
    }

    .server-popover {
      position: fixed;
      top: auto;
      left: 0;
      right: 0;
      bottom: 0;
      width: 100%;
      max-height: 75dvh;
      display: flex;
      flex-direction: column;
      border-radius: var(--radius-lg) var(--radius-lg) 0 0;
      border-bottom: none;
      padding-bottom: env(safe-area-inset-bottom, 0px);
      transform-origin: bottom center;
      animation: sheetIn 240ms cubic-bezier(0.32, 0.72, 0, 1);
    }

    .server-popover-head {
      padding: 0.85rem 1rem;
    }

    .server-close-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      min-width: 44px;
      padding: 0 0.75rem;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: rgba(255, 255, 255, 0.06);
      color: var(--text);
      font-size: 0.84rem;
      font-weight: 600;
    }

    .server-list {
      max-height: none;
      flex: 1;
      padding: 0.5rem;
      gap: 0.25rem;
    }

    .server-option {
      min-height: 46px;
      padding: 0.6rem 0.85rem;
      font-size: 0.92rem;
    }

    .server-popover-foot {
      padding: 0.55rem 0.75rem;
    }

    .server-manage-btn {
      min-height: 44px;
      font-size: 0.86rem;
    }

    @keyframes fadeIn {
      from {
        opacity: 0;
      }
      to {
        opacity: 1;
      }
    }

    @keyframes sheetIn {
      from {
        opacity: 0;
        transform: translateY(100%);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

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
    .shield-btn,
    .next-btn {
      min-height: 44px;
    }

    .manual-bar {
      flex-direction: column;
    }

    .manual-bar input {
      font-size: 1rem;
      min-height: 44px;
    }
  }
</style>
