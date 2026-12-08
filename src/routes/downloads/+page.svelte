<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import DownloadStatus from "$lib/components/DownloadStatus.svelte";
  import VideoPlayer from "$lib/components/VideoPlayer.svelte";
  import { downloads, downloadSize } from "$lib/downloads.svelte";
  import { isTauriRuntime } from "$lib/proxy";
  import type { StreamSource } from "$lib/types";

  const native = isTauriRuntime();
  const id = $derived(Number(page.url.searchParams.get("id")));
  const selected = $derived(downloads.movies.find((movie) => movie.id === id));
  const jobs = $derived(Object.values(downloads.active));
  const failures = $derived(Object.values(downloads.errors).filter(({ id }) => !downloads.active[id]));

  let sources = $state<StreamSource[]>([]);
  let playbackError = $state("");
  let removalError = $state("");
  let removing = $state<Record<number, boolean>>({});

  onMount(() => { if (native) void downloads.load(); });

  $effect(() => {
    const movie = selected;
    sources = [];
    playbackError = "";
    if (!movie) return;

    let current = true;
    downloads.playbackUrl(movie.id).then((url) => {
      if (current) sources = [{ id: String(movie.id), label: movie.title, provider: "Downloads", kind: "mp4", url }];
    }).catch((error) => {
      if (current) playbackError = String(error);
    });
    return () => { current = false; };
  });

  async function remove(movieId: number) {
    if (removing[movieId]) return;
    removing[movieId] = true;
    removalError = "";
    try {
      if (id === movieId) await goto("/downloads", { replaceState: true, noScroll: true });
      await downloads.remove(movieId);
    } catch (error) {
      removalError = String(error);
    } finally {
      delete removing[movieId];
    }
  }
</script>

<div class="container downloads-page">
  <h1>Downloads</h1>

  {#if !native}
    <p>Open Moviebai on your device to download and watch movies offline.</p>
  {:else if downloads.loading}
    <p role="status">Loading downloads…</p>
  {:else if downloads.error}
    <p role="alert">{downloads.error}</p>
    <button type="button" class="btn btn-secondary" onclick={() => downloads.load()}>Retry</button>
  {:else}
    {#if selected}
      <section class="offline-player" aria-label="Offline player">
        <h2>{selected.title}</h2>
        {#if playbackError}
          <p role="alert">{playbackError}</p>
        {:else if sources.length}
          {#key sources[0].url}
            <VideoPlayer {sources} offline />
          {/key}
        {:else}
          <p role="status">Opening movie…</p>
        {/if}
      </section>
    {:else if id}
      <p role="status">This movie is unavailable on this device.</p>
    {/if}

    {#if removalError}
      <p role="alert">{removalError}</p>
    {/if}

    {#if downloads.movies.length || jobs.length || failures.length}
      <ul class="movie-list">
        {#each jobs as job (job.id)}
          <li>
            <strong>{job.title}</strong>
            <DownloadStatus id={job.id} />
          </li>
        {/each}
        {#each failures as failure (failure.id)}
          <li>
            <div class="movie-title">
              <strong>{failure.title}</strong>
              <small role="status">{failure.message}</small>
            </div>
            <div class="movie-actions">
              <a class="btn btn-secondary" href={`/watch?type=movie&id=${failure.id}`}>Open movie</a>
              <button type="button" class="btn btn-secondary" onclick={() => { delete downloads.errors[failure.id]; }}>Dismiss</button>
            </div>
          </li>
        {/each}
        {#each downloads.movies as movie (movie.id)}
          <li>
            <div class="movie-title">
              <strong>{movie.title}</strong>
              <small>{downloadSize(movie.bytes)}</small>
            </div>
            <div class="movie-actions">
              {#if id !== movie.id}
                <a class="btn btn-primary" href={`/downloads?id=${movie.id}`} aria-label={`Watch ${movie.title}`}>Watch</a>
              {:else}
                <a class="btn btn-secondary" href="/downloads" aria-label={`Close ${movie.title}`}>Close</a>
              {/if}
              <button type="button" class="btn btn-secondary" aria-label={`Remove ${movie.title}`} disabled={removing[movie.id]} onclick={() => remove(movie.id)}>
                {removing[movie.id] ? "Removing…" : "Remove"}
              </button>
            </div>
          </li>
        {/each}
      </ul>
    {:else}
      <div class="empty-state">
        <h2>No downloaded movies</h2>
        <p>Open a movie with a direct MP4 or WebM source and choose Download.</p>
        <a href="/search?type=movie" class="btn btn-primary">Browse movies</a>
      </div>
    {/if}
  {/if}
</div>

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

  .movie-list {
    display: grid;
    gap: 0.55rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .movie-list li {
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

  .movie-title {
    display: grid;
    min-width: 0;
    gap: 0.2rem;
  }

  small {
    color: var(--text-secondary);
  }

  .movie-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
