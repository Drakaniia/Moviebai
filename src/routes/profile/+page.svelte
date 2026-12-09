<script lang="ts">
  import { appStore } from "$lib/state.svelte";

  let useRustProxy = $state(appStore.settings.useRustProxy);
  let adblockEnabled = $state(appStore.settings.adblockEnabled);
  let showServerPicker = $state(appStore.settings.showServerPicker);
  let defaultServerId = $state(appStore.settings.defaultServerId ?? "");
  let savedNotice = $state(false);
  let savedTimer: ReturnType<typeof setTimeout> | undefined;

  function savePreferences() {
    appStore.updateSettings({
      ...appStore.settings,
      useRustProxy,
      adblockEnabled,
      showServerPicker,
      defaultServerId,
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
          <label class="setting-copy" for="default-server-select">
            <strong>Default Server</strong>
            <p class="hint">
              Server used automatically when playing movies and TV shows.
            </p>
          </label>
          <select
            id="default-server-select"
            class="setting-select"
            bind:value={defaultServerId}
            onchange={savePreferences}
          >
            <option value="">Auto (Fastest healthy)</option>
            {#each appStore.settings.providers.filter((p) => p.enabled) as provider (provider.id)}
              <option value={provider.id}>{provider.name}</option>
            {/each}
          </select>
        </div>

        <label class="setting-row">
          <div class="setting-copy">
            <strong>Use Rust CORS Proxy (Tauri)</strong>
            <p class="hint">
              Routes HLS manifests, segments, subtitles, and API requests through Rust to avoid
              WebView CORS restrictions and forward custom headers.
            </p>
          </div>
          <input
            type="checkbox"
            bind:checked={useRustProxy}
            onchange={savePreferences}
          />
        </label>

        <label class="setting-row">
          <div class="setting-copy">
            <strong>Built-in Player Adblocker</strong>
            <p class="hint">
              Blocks popups, ad-network scripts, click-jacking overlays, and SSAI ad segments in
              embeds and HLS streams.
            </p>
          </div>
          <input
            type="checkbox"
            bind:checked={adblockEnabled}
            onchange={savePreferences}
          />
        </label>

        <label class="setting-row">
          <div class="setting-copy">
            <strong>Show Server Dropdown</strong>
            <p class="hint">Adds a server selector to the player toolbar.</p>
          </div>
          <input
            type="checkbox"
            bind:checked={showServerPicker}
            onchange={savePreferences}
          />
        </label>
      </div>
    </section>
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

  .setting-row input[type="checkbox"] {
    margin: 0.2rem 0 0;
    width: 18px;
    height: 18px;
    accent-color: var(--accent);
    flex-shrink: 0;
    cursor: pointer;
  }

  .setting-select {
    min-width: 190px;
    max-width: 100%;
    min-height: 40px;
    padding: 0.45rem 0.75rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--bg-card);
    color: var(--text);
    font-size: 0.88rem;
    font-weight: 500;
    flex-shrink: 0;
  }

  @media (max-width: 720px) {
    .profile-grid {
      grid-template-columns: 1fr;
      gap: 2rem;
    }

    .setting-row {
      flex-wrap: wrap;
    }

    .setting-select {
      width: 100%;
      min-height: 44px;
      font-size: 1rem;
    }
  }
</style>
