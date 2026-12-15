<script lang="ts">
  import { onMount } from "svelte";
  import DownloadFolder from "#lib/components/DownloadFolder.svelte";
  import DownloadStatus from "#lib/components/DownloadStatus.svelte";
  import Menu from "#lib/components/ui/Menu.svelte";
  import { downloads } from "#lib/downloads.svelte";
  import { appStore } from "#lib/state.svelte";
  import type { DownloadQualityPref } from "#lib/types";

  const QUALITY_OPTIONS: Array<{ label: string; value: DownloadQualityPref }> = [
    { label: "Always ask", value: "ask" },
    { label: "Best", value: "best" },
    { label: "1080p", value: "1080" },
    { label: "720p", value: "720" },
    { label: "480p", value: "480" },
  ];

  // Paused and failed downloads still need attention, so list everything not finished.
  const unfinished = $derived(downloads.list.filter((entry) => entry.status !== "complete"));
  const saved = $derived(downloads.list.length - unfinished.length);
  const qualityPref = $derived<DownloadQualityPref>(appStore.settings.defaultDownloadQuality ?? "ask");
  const qualityLabel = $derived(
    QUALITY_OPTIONS.find((option) => option.value === qualityPref)?.label ?? "Always ask",
  );

  function setQuality(value: string) {
    appStore.updateSettings({
      ...appStore.settings,
      defaultDownloadQuality: value as DownloadQualityPref,
    });
  }

  onMount(() => void downloads.load());
</script>

<div class="download-settings">
  {#if downloads.loading}
    <p class="hint" role="status">Loading downloads…</p>
  {:else if downloads.error}
    <p role="alert">{downloads.error}</p>
  {:else}
    <DownloadFolder />
    <section class="quality-row" aria-label="Default download quality">
      <div class="quality-copy">
        <strong>Default quality</strong>
        <p class="hint">Choose a quality every time, or automatically pick up to your limit.</p>
      </div>
      <Menu
        label="Default download quality"
        align="end"
        selected={qualityPref}
        items={QUALITY_OPTIONS}
        onselect={setQuality}
      >{qualityLabel}</Menu>
    </section>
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

  .quality-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    padding: 0.85rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
  }

  .quality-copy {
    display: grid;
    flex: 1 1 14rem;
    gap: 0.2rem;
  }

  .quality-copy .hint {
    font-size: 0.85rem;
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
