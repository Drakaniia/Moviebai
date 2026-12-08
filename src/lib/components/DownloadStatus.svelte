<script lang="ts">
  import { downloads, downloadSize, percentDownloaded } from "$lib/downloads.svelte";

  let { id }: { id: number } = $props();
  const job = $derived(downloads.active[id]);
  const progress = $derived(job?.progress);
  const percent = $derived(progress ? percentDownloaded(progress) : undefined);
</script>

{#if job}
  <div class="download-status">
    <progress max="100" value={percent} aria-label={`Downloading ${job.title}`}></progress>
    <span role="status">
      {#if job.canceling}
        Canceling…
      {:else if percent !== undefined}
        {percent}%
      {:else if progress?.received}
        {downloadSize(progress.received)} downloaded
      {:else}
        Starting download…
      {/if}
    </span>
    <button type="button" class="btn btn-secondary" disabled={!progress || job.canceling} onclick={() => downloads.cancel(id)}>
      Cancel
    </button>
  </div>
{/if}

{#if downloads.errors[id]}
  <p class="status-message" role="status">{downloads.errors[id].message}</p>
{/if}

<style>
  .download-status {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.65rem;
  }

  progress {
    flex: 1 1 6rem;
    min-width: 0;
    max-width: 12rem;
    accent-color: var(--accent);
  }

  .status-message {
    margin: 0;
    color: var(--text-secondary);
  }
</style>
