<script lang="ts">
  import { onMount } from "svelte";
  import DownloadStatus from "#lib/components/DownloadStatus.svelte";
  import Menu from "#lib/components/ui/Menu.svelte";
  import Toggle from "#lib/components/ui/Toggle.svelte";
  import { downloads, downloadSize, type DownloadItem, type MediaStream, type Variant } from "#lib/downloads.svelte";
  import type { StreamSource } from "#lib/types";

  let { item, source }: { item: DownloadItem; source: StreamSource | null } = $props();

  type Probe = Awaited<ReturnType<typeof downloads.probe>>;

  const entry = $derived(downloads.entries[item.key]);
  // Direct sources are downloadable as-is; embeds need the stream their player requested.
  const stream = $derived<MediaStream | undefined>(
    source && source.kind !== "embed" ? { url: source.url, headers: source.headers ?? {} } : downloads.capturedStream,
  );
  const subtitles = $derived([
    ...new Set([
      ...(source?.subtitles ?? []).map((track) => track.url).filter((url) => /^https?:/i.test(url)),
      ...downloads.capturedSubtitles,
    ]),
  ]);

  let checking = $state(false);
  let message = $state("");
  let choice = $state<{ stream: MediaStream; probe: Probe } | null>(null);
  let withSubtitles = $state(true);

  onMount(() => { void downloads.load(); });

  $effect(() => {
    void source?.url;
    downloads.resetCapture();
    choice = null;
    message = "";
  });

  async function begin() {
    message = "";
    if (!stream) {
      message = "Start playing the video first. Download unlocks once the stream loads.";
      return;
    }
    checking = true;
    try {
      const probe = await downloads.probe(stream);
      if (probe.variants.length > 1 || subtitles.length) choice = { stream, probe };
      else await save(stream, probe, probe.variants[0]);
    } catch (error) {
      message = String(error);
    } finally {
      checking = false;
    }
  }

  async function save(stream: MediaStream, probe: Probe, variant: Variant) {
    choice = null;
    try {
      await downloads.start(item, stream, probe, variant, withSubtitles ? subtitles : []);
    } catch (error) {
      message = String(error);
    }
  }
</script>

<div class="download-button">
  {#if downloads.error}
    <span role="alert">{downloads.error}</span>
  {:else if entry?.status === "complete"}
    <span>Downloaded · {downloadSize(entry.bytes)}</span>
    <a href={`/downloads?key=${entry.key}`} class="btn btn-secondary">Watch offline</a>
  {:else if entry && entry.status !== "failed"}
    <DownloadStatus key={item.key} />
  {:else if choice}
    {@const current = choice}
    <div class="choice" role="group" aria-label="Download options">
      {#if subtitles.length}
        <Toggle bind:checked={withSubtitles} label="Save {subtitles.length} subtitle {subtitles.length === 1 ? 'file' : 'files'}" />
      {/if}
      {#if current.probe.variants.length > 1}
        <Menu
          label="Choose download quality"
          variant="primary"
          items={current.probe.variants.map((v) => ({ label: v.label, value: v.url + v.label }))}
          onselect={(value) => save(current.stream, current.probe, current.probe.variants.find((v) => v.url + v.label === value)!)}
        >Download</Menu>
      {:else}
        <button type="button" class="btn btn-primary" onclick={() => save(current.stream, current.probe, current.probe.variants[0])}>Download</button>
      {/if}      <button type="button" class="btn btn-ghost" onclick={() => (choice = null)}>Cancel</button>
    </div>
  {:else}
    <button type="button" class="btn btn-primary" disabled={checking || downloads.loading} onclick={begin}>
      {checking ? "Checking…" : "Download"}
    </button>
    {#if entry}<DownloadStatus key={item.key} />{/if}
  {/if}
  {#if message}<span role="status">{message}</span>{/if}
</div>

<style>
  .download-button,
  .choice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }
</style>
