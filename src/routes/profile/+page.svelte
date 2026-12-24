<script lang="ts">
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import DownloadSettings from "#lib/components/DownloadSettings.svelte";
  import Menu from "#lib/components/ui/Menu.svelte";
  import Toggle from "#lib/components/ui/Toggle.svelte";
  import { isTauriRuntime } from "#lib/proxy";
  import { SUBTITLE_LANGUAGES } from "#lib/subtitles";
  import { appStore } from "#lib/state.svelte";
  import { isAndroidTv } from "#lib/tv";
  import type { PlaybackQualityPref } from "#lib/types";
  import { REGION_OPTIONS, regionLabel } from "#lib/upcoming";
  import { checkForUpdate, getAppVersion, type UpdateInfo } from "#lib/updater";

  const PLAYBACK_QUALITY_OPTIONS: Array<{ label: string; value: PlaybackQualityPref }> = [
    { label: "Auto (best for connection)", value: "auto" },
    { label: "Up to 1080p", value: "1080" },
    { label: "Up to 720p", value: "720" },
    { label: "Up to 480p", value: "480" },
  ];
  const SUBTITLE_LANGUAGE_OPTIONS = [
    { label: "Off", value: "off" },
    ...SUBTITLE_LANGUAGES.map((l) => ({ label: l.name, value: l.code })),
  ];

  let useRustProxy = $state(appStore.settings.useRustProxy);
  let adblockEnabled = $state(appStore.settings.adblockEnabled);
  let showServerPicker = $state(appStore.settings.showServerPicker);
  let defaultServerId = $state(appStore.settings.defaultServerId ?? "builtin-vidfast");
  let tvMode = $state(Boolean(appStore.settings.tvMode));
  let autoplayTrailers = $state(appStore.settings.autoplayTrailers !== false);
  let playbackQuality = $state<PlaybackQualityPref>(appStore.settings.defaultPlaybackQuality ?? "auto");
  let subtitleLanguage = $state(appStore.settings.subtitleLanguage ?? "eng");
  let showSubtitleControls = $state(appStore.settings.showSubtitleControls !== false);
  let region = $state(appStore.region);
  let savedNotice = $state(false);
  let savedTimer: ReturnType<typeof setTimeout> | undefined;

  let appVersion = $state("");
  let checkingUpdate = $state(false);
  let updating = $state(false);
  let updateStatus = $state("");
  let updateError = $state("");
  let availableUpdate = $state<UpdateInfo | null>(null);

  const enabledProviders = $derived(appStore.settings.providers.filter((p) => p.enabled));
  const vidfastProvider = $derived(enabledProviders.find((p) => p.id === "builtin-vidfast"));
  const otherProviders = $derived(enabledProviders.filter((p) => p.id !== "builtin-vidfast"));

  onMount(() => {
    getAppVersion().then((v) => {
      appVersion = v;
    });
    checkForUpdate()
      .then((info) => {
        if (info) {
          availableUpdate = info;
          updateStatus = `v${info.version} available`;
        }
      })
      .catch(() => {});
  });

  async function handleCheckUpdate() {
    if (checkingUpdate || updating) return;
    checkingUpdate = true;
    updateStatus = "";
    updateError = "";
    availableUpdate = null;
    try {
      const info = await checkForUpdate();
      if (info) {
        availableUpdate = info;
        updateStatus = `v${info.version} available`;
      } else {
        updateStatus = "Up to date";
      }
    } catch {
      updateError = "Could not check for updates";
    } finally {
      checkingUpdate = false;
    }
  }

  async function handleInstallUpdate() {
    if (!availableUpdate || updating) return;
    updating = true;
    updateError = "";
    try {
      await availableUpdate.install();
    } catch (err) {
      updateError = err instanceof Error ? err.message : "Update failed";
      updating = false;
    }
  }

  function goBack() {
    if (history.length > 1) history.back();
    else void goto("/");
  }

  function savePreferences() {
    appStore.updateSettings({
      ...appStore.settings,
      useRustProxy,
      adblockEnabled,
      showServerPicker,
      defaultServerId,
      defaultPlaybackQuality: playbackQuality,
      subtitleLanguage,
      showSubtitleControls,
      tvMode,
      autoplayTrailers,
      region,
    });
    savedNotice = true;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => {
      savedNotice = false;
    }, 1800);
  }
</script>

<div class="profile-page">
  <header class="profile-head">
    <button type="button" class="back-link" onclick={goBack}>← Back</button>
    <h1>Profile</h1>
    <p class="subtitle">Local library and playback preferences stored on this device.</p>
  </header>

  <div class="profile-grid">
    <aside class="library-summary" aria-label="Library overview">
      <h2 class="section-label">Library</h2>
      <ul class="summary-links">
        <li>
          <a href="/watchlist" class="summary-link">
            <span>My List</span>
            <span class="summary-count">{appStore.watchlist.length} saved</span>
          </a>
        </li>
        <li>
          <a href="/watchlist" class="summary-link">
            <span>Continue Watching</span>
            <span class="summary-count">{appStore.progress.length} in progress</span>
          </a>
        </li>
        <li>
          <a href="/upcoming" class="summary-link">
            <span>Reminders</span>
            <span class="summary-count">{appStore.reminders.length} upcoming</span>
          </a>
        </li>
      </ul>
    </aside>

    <section class="settings-section" aria-labelledby="playback-heading">
      <div class="section-head">
        <h2 id="playback-heading" class="section-label">Playback &amp; Network</h2>
        {#if savedNotice}
          <span class="saved-status" role="status">Saved</span>
        {/if}
      </div>

      <div class="setting-rows">
        <div class="setting-row">
          <div class="setting-copy">
            <strong>Default Server</strong>
            <p class="hint">
              Server used automatically when playing movies and TV shows.
            </p>
          </div>
          <Menu
            label="Default Server"
            align="end"
            selected={defaultServerId}
            items={[
              ...(vidfastProvider ? [{ label: vidfastProvider.name, value: vidfastProvider.id }] : []),
              { label: "Auto (Fastest healthy)", value: "" },
              ...otherProviders.map((p) => ({ label: p.name, value: p.id })),
            ]}
            onselect={(v) => { defaultServerId = v; savePreferences(); }}
          >{[vidfastProvider, ...otherProviders].find((p) => p?.id === defaultServerId)?.name ?? "Auto (Fastest healthy)"}</Menu>
        </div>

        <div class="setting-row">
          <div class="setting-copy">
            <strong>Default Quality</strong>
            <p class="hint">
              {appStore.tvMode
                ? "TV mode defaults to 720p for smoother playback when set to Auto."
                : "Highest resolution streams start at. Change it per video from the player toolbar."}
            </p>
          </div>
          <Menu
            label="Default Quality"
            align="end"
            selected={playbackQuality}
            items={PLAYBACK_QUALITY_OPTIONS}
            onselect={(v) => { playbackQuality = v as PlaybackQualityPref; savePreferences(); }}
          >{PLAYBACK_QUALITY_OPTIONS.find((o) => o.value === playbackQuality)?.label}</Menu>
        </div>

        <div class="setting-row">
          <div class="setting-copy">
            <strong>Subtitle Language</strong>
            <p class="hint">Loads subtitles from OpenSubtitles automatically. Other languages stay in the player's CC menu.</p>
          </div>
          <Menu
            label="Subtitle Language"
            align="end"
            selected={subtitleLanguage}
            items={SUBTITLE_LANGUAGE_OPTIONS}
            onselect={(v) => { subtitleLanguage = v; savePreferences(); }}
          >{SUBTITLE_LANGUAGE_OPTIONS.find((o) => o.value === subtitleLanguage)?.label}</Menu>
        </div>

        <div class="setting-row">
          <div class="setting-copy">
            <strong>Cinema Region</strong>
            <p class="hint">Country used for upcoming theatrical and digital release dates.</p>
          </div>
          <Menu
            label="Cinema Region"
            align="end"
            selected={region}
            items={REGION_OPTIONS.map((r) => ({ label: r.name, value: r.code, hint: r.code }))}
            onselect={(v) => { region = v; savePreferences(); }}
          >{regionLabel(region)} ({region})</Menu>
        </div>

        <div class="setting-row">
          <div class="setting-copy">
            <strong>Subtitle Controls in Player</strong>
            <p class="hint">Shows the CC toggle and subtitle dropdown under the player.</p>
          </div>
          <Toggle bare label="Subtitle Controls in Player" bind:checked={showSubtitleControls} onchange={savePreferences} />
        </div>

        <div class="setting-row">
          <div class="setting-copy">
            <strong>Use Rust CORS Proxy (Tauri)</strong>
            <p class="hint">
              Routes HLS manifests, segments, subtitles, and API requests through Rust to avoid
              WebView CORS restrictions and forward custom headers.
            </p>
          </div>
          <Toggle bare label="Use Rust CORS Proxy (Tauri)" bind:checked={useRustProxy} onchange={savePreferences} />
        </div>

        <div class="setting-row">
          <div class="setting-copy">
            <strong>Built-in Player Adblocker</strong>
            <p class="hint">
              Blocks popups, ad-network scripts, click-jacking overlays, and SSAI ad segments in
              embeds and HLS streams.
            </p>
          </div>
          <Toggle bare label="Built-in Player Adblocker" bind:checked={adblockEnabled} onchange={savePreferences} />
        </div>

        <div class="setting-row">
          <div class="setting-copy">
            <strong>Show Server Dropdown</strong>
            <p class="hint">Adds a server selector to the player toolbar.</p>
          </div>
          <Toggle bare label="Show Server Dropdown" bind:checked={showServerPicker} onchange={savePreferences} />
        </div>

        <div class="setting-row">
          <div class="setting-copy">
            <strong>TV Mode</strong>
            {#if isAndroidTv()}
              <p class="hint">Always on for Android TV and the TV APK.</p>
            {:else}
              <p class="hint">Fullscreen, larger UI, and arrow-key / remote navigation. Backspace goes back.</p>
            {/if}
          </div>
          {#if isAndroidTv()}
            <Toggle bare label="TV Mode" checked disabled />
          {:else}
            <Toggle bare label="TV Mode" bind:checked={tvMode} onchange={savePreferences} />
          {/if}
        </div>

        {#if !appStore.tvMode}
          <div class="setting-row">
            <div class="setting-copy">
              <strong>Autoplay Trailers</strong>
              <p class="hint">Plays the YouTube trailer muted in the home page banner.</p>
            </div>
            <Toggle bare label="Autoplay Trailers" bind:checked={autoplayTrailers} onchange={savePreferences} />
          </div>
        {/if}
      </div>
    </section>

    <section class="settings-section" aria-labelledby="updates-heading">
      <div class="section-head">
        <h2 id="updates-heading" class="section-label">App &amp; Updates</h2>
        {#if availableUpdate}
          <span class="update-badge" role="status">v{availableUpdate.version} available</span>
        {:else if updateStatus === "Up to date"}
          <span class="saved-status" role="status">Up to date</span>
        {/if}
      </div>

      <div class="setting-rows">
        <div class="setting-row setting-row--static">
          <div class="setting-copy">
            <strong>Version</strong>
            <p class="hint">
              {appVersion ? `v${appVersion}` : "Loading..."}
              {#if updateStatus && !availableUpdate}
                · {updateStatus}
              {/if}
            </p>
            {#if updateError}
              <p class="update-error" role="alert">{updateError}</p>
            {/if}
          </div>
          <div class="version-actions">
            {#if availableUpdate}
              <button
                type="button"
                class="btn btn-primary btn-sm"
                onclick={handleInstallUpdate}
                disabled={updating}
              >
                {updating ? "Updating..." : availableUpdate.kind === "desktop" ? "Update & Restart" : "Download"}
              </button>
            {/if}
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              onclick={handleCheckUpdate}
              disabled={checkingUpdate || updating}
            >
              {checkingUpdate ? "Checking..." : "Check for updates"}
            </button>
          </div>
        </div>
      </div>
    </section>

    {#if isTauriRuntime() && !appStore.tvMode}
      <section class="settings-section downloads-section" aria-labelledby="downloads-heading">
        <div class="section-head">
          <h2 id="downloads-heading" class="section-label">Downloads</h2>
        </div>
        <DownloadSettings />
      </section>
    {/if}
  </div>
</div>

<style>
  .profile-page {
    max-width: 920px;
    margin: 0 auto;
    padding: 2rem var(--rail-pad) 3.5rem;
  }

  .profile-head {
    padding-bottom: 1.5rem;
    border-bottom: 1px solid var(--border);
  }

  .back-link {
    border: 0;
    background: transparent;
    padding: 0;
    margin-bottom: 0.5rem;
    font-size: 0.84rem;
    color: var(--text-muted);
    cursor: pointer;
  }

  .back-link:hover {
    color: var(--text);
  }

  h1 {
    margin: 0;
    font-family: Georgia, "Times New Roman", serif;
    font-size: clamp(1.75rem, 3vw, 2.2rem);
    font-weight: 500;
    letter-spacing: 0.01em;
  }

  .subtitle {
    margin: 0.4rem 0 0;
    font-size: 0.92rem;
    color: var(--text-muted);
  }

  .profile-grid {
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr);
    gap: 2.5rem;
    padding-top: 1.75rem;
    align-items: start;
  }

  /* Last grid column: the right column on desktop, the only column on mobile. */
  .settings-section {
    grid-column: -2 / -1;
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 0.75rem;
  }

  .section-label {
    margin: 0 0 0.75rem;
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .section-head .section-label {
    margin: 0;
  }

  .saved-status {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--hd-green);
  }

  .summary-links {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--border);
  }

  .summary-link {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 44px;
    padding: 0.65rem 0;
    border-bottom: 1px solid var(--border);
    font-size: 0.92rem;
    transition: color 160ms ease;
  }

  .summary-link:hover {
    color: var(--accent-hover);
  }

  .summary-count {
    font-size: 0.84rem;
    color: var(--text-muted);
  }

  .setting-rows {
    border-top: 1px solid var(--border);
  }

  .setting-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.25rem;
    min-height: 44px;
    padding: 1.1rem 0;
    border-bottom: 1px solid var(--border);
    cursor: pointer;
  }

  .setting-copy {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .setting-copy strong {
    font-size: 0.95rem;
    font-weight: 600;
  }

  .hint {
    margin: 0;
    font-size: 0.85rem;
    color: var(--text-muted);
    max-width: 56ch;
  }



  .setting-row--static {
    cursor: default;
  }

  .version-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  .update-badge {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--accent-hover);
  }

  .update-error {
    margin: 0.25rem 0 0;
    font-size: 0.82rem;
    color: var(--danger, #f87171);
  }


  @media (max-width: 720px) {
    .profile-grid {
      grid-template-columns: 1fr;
      gap: 2rem;
    }

    .setting-row {
      flex-wrap: wrap;
    }

  }
</style>
