<script lang="ts">
  import { onMount } from "svelte";
  import DownloadStatus from "$lib/components/DownloadStatus.svelte";
  import { downloads, type DownloadMovie } from "$lib/downloads.svelte";
  import type { StreamSource } from "$lib/types";

  let { movie, source, loading }: { movie: DownloadMovie; source?: StreamSource; loading: boolean } = $props();
  const saved = $derived(downloads.movies.some(({ id }) => id === movie.id));

  onMount(() => { void downloads.load(); });
</script>

<div class="movie-download">
  {#if saved}
    <a href={`/downloads?id=${movie.id}`} class="btn btn-secondary">Watch offline</a>
  {:else if downloads.active[movie.id]}
    <DownloadStatus id={movie.id} />
  {:else if downloads.error}
    <button type="button" class="btn btn-secondary" onclick={() => downloads.load()}>Retry offline storage</button>
    <span role="status">{downloads.error}</span>
  {:else if !downloads.loading && !loading && source}
    <button type="button" class="btn btn-secondary" title={`Save from ${source.label}`} onclick={() => source && downloads.save(movie, source)}>
      Download
    </button>
    <DownloadStatus id={movie.id} />
  {:else if !downloads.loading && !loading}
    <span>Downloads require a direct MP4 or WebM source.</span>
    <DownloadStatus id={movie.id} />
  {/if}
</div>

<style>
  .movie-download {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .movie-download:empty {
    display: none;
  }
</style>
