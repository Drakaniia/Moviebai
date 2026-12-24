<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import DownloadFolder from "#lib/components/DownloadFolder.svelte";
  import DownloadStatus from "#lib/components/DownloadStatus.svelte";
  import Sheet from "#lib/components/ui/Sheet.svelte";
  import { toasts } from "#lib/components/ui/toast.svelte";
  import VideoPlayer from "#lib/components/VideoPlayer.svelte";
  import { downloads, downloadSize, type DownloadEntry } from "#lib/downloads.svelte";
  import { isTauriRuntime } from "#lib/proxy";
  import { appStore } from "#lib/state.svelte";
  import type { StreamSource } from "#lib/types";

  const native = isTauriRuntime();
  const key = $derived(page.url.searchParams.get("key"));
  const selected = $derived(key ? downloads.entries[key] : undefined);

  let sources = $state<StreamSource[]>([]);
  let playbackError = $state("");
  let actionError = $state("");
  let removing = $state<Record<string, boolean>>({});

  onMount(() => { if (native && !appStore.tvMode) void downloads.load(); });

  $effect(() => {
    const entry = selected?.status === "complete" ? selected : undefined;
    sources = [];
    playbackError = "";
    if (!entry) return;

    let current = true;
    downloads.playback(entry.key).then(({ video, subtitles, subtitleTracks }) => {
      if (!current) return;
      const tracks = subtitleTracks?.length
        ? subtitleTracks.map((t) => ({ label: t.label, lang: t.lang, url: t.url, default: t.default }))
        : subtitles.map((url, index) => ({ label: `Subtitle ${index + 1}`, lang: "", url, default: index === 0 }));
      sources = [{
        id: entry.key,
        label: entry.title,
        provider: "Downloads",
        kind: "mp4",
        url: video,
        subtitles: tracks,
      }];
    }).catch((error) => {
      if (current) playbackError = String(error);
    });
    return () => { current = false; };
  });

  function watchHref(entry: DownloadEntry) {
    const episode = entry.mediaType === "tv" ? `&s=${entry.season}&e=${entry.episode}` : "";
    return `/watch?type=${entry.mediaType}&id=${entry.tmdbId}${episode}`;
  }

  async function run(action: () => Promise<unknown>) {
    actionError = "";
    try {
      await action();
    } catch (error) {
      actionError = String(error);
    }
  }

  async function reveal(path: string) {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path);
  }

  let pending = $state<DownloadEntry | null>(null);
  let sheetOpen = $state(false);
  $effect(() => { if (!sheetOpen) pending = null; });

  function ask(entry: DownloadEntry) {
    if (entry.status !== "complete") return void remove(entry, true);
    pending = entry;
    sheetOpen = true;
  }

  async function remove(entry: DownloadEntry, deleteFile: boolean) {
    sheetOpen = false;
    if (removing[entry.key]) return;
    removing[entry.key] = true;
    await run(async () => {
      if (key === entry.key) await goto("/downloads", { replace: true, reset: false });
      await downloads.remove(entry.key, deleteFile);
      toasts.show(deleteFile ? `Deleted ${entry.title}` : `Removed ${entry.title} from list`);
    });
    delete removing[entry.key];
  }</script>

<div class="container downloads-page">
  <h1>Downloads</h1>
  {#if appStore.tvMode}
    <p>Downloads are disabled in TV mode.</p>
  {:else if !native}
    <p>Open Moviebai on your device to download movies and episodes.</p>
  {:else if downloads.loading}
    <p role="status">Loading downloads…</p>
  {:else if downloads.error}
    <p role="alert">{downloads.error}</p>
    <button type="button" class="btn btn-secondary" onclick={() => downloads.load()}>Retry</button>
  {:else}
    <DownloadFolder />

    {#if selected}
      <section class="offline-player" aria-label="Offline player">
        <h2>{selected.title}</h2>
        {#if playbackError}
          <p role="alert">{playbackError}</p>
        {:else if sources.length}
          {#key sources[0].url}
            <VideoPlayer {sources} offline />
          {/key}
        {:else if selected.status === "complete"}
          <p role="status">Opening…</p>
        {:else}
          <p role="status">This download is not finished yet.</p>
        {/if}
      </section>
    {:else if key}
      <p role="status">This download is unavailable on this device.</p>
    {/if}

    {#if actionError}
      <p role="alert">{actionError}</p>
    {/if}

    {#if downloads.list.length}
      <ul class="item-list">
        {#each downloads.list as entry (entry.key)}
          <li>
            <div class="item-title">
              <strong>{entry.title}</strong>
              {#if entry.status === "complete"}
                <small>
                  {downloadSize(entry.bytes)}{entry.quality ? ` · ${entry.quality}` : ""}{entry.subtitleFiles.length ? ` · ${entry.subtitleFiles.length} subtitle${entry.subtitleFiles.length > 1 ? "s" : ""}${entry.embeddedSubtitles ? " (embedded)" : ""}` : ""}
                </small>
                {#if entry.error}<small role="status">{entry.error}</small>{/if}
              {:else}
                <DownloadStatus key={entry.key} />
              {/if}
            </div>
            <div class="item-actions">
              {#if entry.status === "complete"}
                {#if key !== entry.key}
                  <a class="btn btn-primary" href={`/downloads?key=${entry.key}`} aria-label={`Watch ${entry.title}`}>Watch</a>
                {:else}
                  <a class="btn btn-secondary" href="/downloads" aria-label={`Close ${entry.title}`}>Close</a>
                {/if}
                {#if entry.file && !/android/i.test(navigator.userAgent)}
                  <button type="button" class="btn btn-secondary" onclick={() => run(() => reveal(entry.file!))}>Show in folder</button>
                {/if}
              {:else if entry.status === "failed"}
                <a class="btn btn-secondary" href={watchHref(entry)}>Open title</a>
              {/if}
              {#if entry.status !== "converting"}
                <button type="button" class="btn btn-danger" aria-label={`Remove ${entry.title}`} disabled={removing[entry.key]} onclick={() => ask(entry)}>
                  {removing[entry.key] ? "Removing…" : "Remove"}
                </button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {:else}
      <div class="empty-state">
        <h2>No downloads yet</h2>
        <p>Start playing a movie or episode, then choose Download under the player.</p>
        <a href="/search" class="btn btn-primary">Browse titles</a>
      </div>
    {/if}
  {/if}
</div>

<Sheet bind:open={sheetOpen} title="Remove download?">
  {#if pending}
    {@const entry = pending}
    <p>"{entry.title}" can be deleted from your Downloads folder, or only removed from this list.</p>
    <button type="button" class="btn btn-danger btn-lg" onclick={() => remove(entry, true)}>Delete file</button>
    <button type="button" class="btn btn-secondary btn-lg" onclick={() => remove(entry, false)}>Remove from list only</button>
    <button type="button" class="btn btn-ghost btn-lg" onclick={() => (sheetOpen = false)}>Cancel</button>
  {/if}
</Sheet>

<style>
  .downloads-page {
    display: grid;
    gap: 1rem;
    padding-block: 1.25rem 2.5rem;
  }

  h1, h2, p {
    margin: 0;
  }

  h1 {
    font-size: clamp(1.4rem, 3vw, 2rem);
  }

  h2 {
    font-size: 1.15rem;
  }

  .offline-player {
    display: grid;
    gap: 0.6rem;
  }

  .item-list {
    display: grid;
    gap: 0.55rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .item-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    padding: 0.85rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
    overflow-wrap: anywhere;
  }

  .item-title {
    display: grid;
    flex: 1 1 16rem;
    min-width: 0;
    gap: 0.2rem;
  }

  small {
    color: var(--text-secondary);
  }

  .item-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
