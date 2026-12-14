<script lang="ts">
  import { onMount } from "svelte";
  import DownloadFolder from "#lib/components/DownloadFolder.svelte";
  import DownloadStatus from "#lib/components/DownloadStatus.svelte";
  import { downloads } from "#lib/downloads.svelte";

  // Paused and failed downloads still need attention, so list everything not finished.
  const unfinished = $derived(downloads.list.filter((entry) => entry.status !== "complete"));
  const saved = $derived(downloads.list.length - unfinished.length);

  onMount(() => void downloads.load());
</script>

<div class="download-settings">
  {#if downloads.loading}
    <p class="hint" role="status">Loading downloads…</p>
  {:else if downloads.error}
    <p role="alert">{downloads.error}</p>
  {:else}
    <DownloadFolder />
    {#if unfinished.length}
      <ul class="running">
        {#each unfinished as entry (entry.key)}
          <li>
            <strong>{entry.title}</strong>
            <DownloadStatus key={entry.key} />
          </li>
        {/each}
      </ul>
    {:else}
      <p class="hint">No downloads in progress.</p>
    {/if}
    <a href="/downloads" class="btn btn-secondary open-downloads">
      Open Downloads{saved ? ` (${saved} saved)` : ""}
    </a>
  {/if}
</div>

<style>
  .download-settings {
    display: grid;
    gap: 0.75rem;
  }

  .running {
    display: grid;
    gap: 0.55rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .running li {
    display: grid;
    gap: 0.4rem;
    padding: 0.85rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
    overflow-wrap: anywhere;
  }

  p {
    margin: 0;
  }

  .hint {
    color: var(--text-secondary);
  }

  .open-downloads {
    justify-self: start;
  }
</style>
