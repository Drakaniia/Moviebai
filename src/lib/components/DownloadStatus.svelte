<script lang="ts">
  import { downloadEstimate, formatDuration } from "#lib/download-stats";
  import { downloads, downloadPercent, downloadSize } from "#lib/downloads.svelte";

  let { key }: { key: string } = $props();

  const entry = $derived(downloads.entries[key]);
  const percent = $derived(entry ? downloadPercent(entry) : undefined);
  const speed = $derived(entry?.status === "downloading" ? downloads.speeds[key] : undefined);
  const estimate = $derived(entry ? downloadEstimate(entry, speed) : {});
  const detail = $derived(
    [
      percent === undefined ? undefined : `${percent}%`,
      entry && (estimate.totalBytes ? `${downloadSize(entry.bytes)} of ~${downloadSize(estimate.totalBytes)}` : downloadSize(entry.bytes)),
      speed === undefined ? undefined : `${downloadSize(speed)}/s`,
      estimate.secondsLeft === undefined ? undefined : `${formatDuration(estimate.secondsLeft)} left`,
    ].filter(Boolean).join(" · "),
  );
  let busy = $state(false);
  let actionError = $state("");

  async function run(action: () => Promise<unknown>) {
    busy = true;
    actionError = "";
    try {
      await action();
    } catch (error) {
      actionError = String(error);
    } finally {
      busy = false;
    }
  }
</script>

{#if entry && entry.status !== "complete"}
  <div class="download-status">
    {#if entry.status !== "failed"}
      <progress max="100" value={entry.status === "converting" ? undefined : percent} aria-label={`Download progress for ${entry.title}`}></progress>
    {/if}
    <span role="status">
      {#if entry.status === "queued"}
        Waiting to start…
      {:else if entry.status === "converting"}
        Saving MP4…
      {:else if entry.status === "failed"}
        Failed
      {:else}
        {entry.status === "paused" ? "Paused" : "Downloading"}
      {/if}
    </span>
    {#if detail && (entry.status === "downloading" || entry.status === "paused")}
      <!-- Not a live region: it changes several times a second. The progress bar carries the value. -->
      <span class="detail">{detail}</span>
    {/if}
    {#if entry.status === "downloading" || entry.status === "queued"}
      <button type="button" class="btn btn-secondary" disabled={busy} onclick={() => run(() => downloads.pause(key))}>Pause</button>
    {:else if entry.status === "paused" || entry.status === "failed"}
      <button type="button" class="btn btn-secondary" disabled={busy} onclick={() => run(() => downloads.resume(key))}>
        {entry.status === "failed" ? "Retry" : "Resume"}
      </button>
    {/if}
    {#if entry.status !== "converting"}
      <button type="button" class="btn btn-secondary" disabled={busy} onclick={() => run(() => downloads.remove(key, true))}>Cancel</button>
    {/if}
  </div>
{/if}

{#if entry?.error}
  <p class="status-message" role="alert">{entry.error}</p>
{/if}
{#if actionError}
  <p class="status-message" role="alert">{actionError}</p>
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

  .detail {
    color: var(--text-secondary);
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }

  .status-message {
    margin: 0;
    color: var(--text-secondary);
  }
</style>
