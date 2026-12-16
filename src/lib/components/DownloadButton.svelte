<script lang="ts">
  import { onMount } from "svelte";
  import DownloadStatus from "#lib/components/DownloadStatus.svelte";
  import Menu from "#lib/components/ui/Menu.svelte";
  import Toggle from "#lib/components/ui/Toggle.svelte";
  import { formatVariantLabel, pickPreferredVariant } from "#lib/download-stats";
  import { downloads, downloadSize, type DownloadItem, type MediaStream, type Variant } from "#lib/downloads.svelte";
  import { appStore } from "#lib/state.svelte";
  import type { StreamSource } from "#lib/types";

  let {
    item,
    source,
    duration,
    onlineSubtitle = null,
  }: { item: DownloadItem; source: StreamSource | null; duration?: number; onlineSubtitle?: string | null } = $props();

  type Probe = Awaited<ReturnType<typeof downloads.probe>>;

  const UNSUPPORTED = "This server's stream can't be downloaded. Try another server.";
  const isAndroid = /android/i.test(navigator.userAgent);
  const entry = $derived(downloads.entries[item.key]);
  // Direct sources are downloadable as-is; embeds probe captured playlists (newest first, preferring masters).
  const candidates = $derived<MediaStream[]>(
    source && source.kind !== "embed"
      ? [{ url: source.url, headers: source.headers ?? {}, kind: source.kind === "hls" ? "hls" : "file" }]
      : downloads.capturedStreams,
  );
  const effectiveDuration = $derived(duration && duration > 0 ? duration : item.durationSeconds);
  const subtitles = $derived([
    ...new Set([
      ...(source?.subtitles ?? []).map((track) => track.url).filter((url) => /^https?:/i.test(url)),
      ...downloads.capturedSubtitles,
      ...(onlineSubtitle ? [onlineSubtitle] : []),
    ]),
  ]);

  let checking = $state(false);
  let message = $state("");
  let choice = $state<{ stream: MediaStream; probe: Probe } | null>(null);
  let selectedIndex = $state(0);
  let withSubtitles = $state(true);

  onMount(() => { void downloads.load(); });

  $effect(() => {
    void source?.url;
    void item.key;
    downloads.resetCapture();
    choice = null;
    selectedIndex = 0;
    message = "";
  });

  async function begin() {
    message = "";
    if (!candidates.length) {
      message = downloads.playbackSeen
        ? UNSUPPORTED
        : "Start playing the video first. Download unlocks once the stream loads.";
      return;
    }
    checking = true;
    try {
      const { stream, probe } = await downloads.probeBest(candidates);
      const pref = appStore.settings.defaultDownloadQuality ?? "ask";
      const usable = isAndroid ? probe.variants.filter((v) => !v.audio) : probe.variants;
      const picked = pickPreferredVariant(usable.length ? usable : probe.variants, pref);
      const index = Math.max(0, probe.variants.indexOf(picked));
      const needsChoice = subtitles.length > 0 || (probe.variants.length > 1 && pref === "ask");
      if (needsChoice) {
        selectedIndex = index;
        choice = { stream, probe };
      } else {
        await save(stream, probe, probe.variants[index]);
      }
    } catch (error) {
      // Every captured stream failed to probe (protected, unknown format): explain and point elsewhere.
      message = `${String(error)} ${UNSUPPORTED}`;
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
    {@const activeVariant = current.probe.variants[selectedIndex] ?? current.probe.variants[0]}
    <div class="choice" role="group" aria-label="Download options">
      {#if current.probe.variants.length > 1}
        <Menu
          label="Download quality"
          selected={String(selectedIndex)}
          items={current.probe.variants.map((v, i) => ({
            label: formatVariantLabel(v, effectiveDuration),
            value: String(i),
            disabled: isAndroid && Boolean(v.audio),
            hint: isAndroid && v.audio ? "No audio merge" : undefined,
          }))}
          onselect={(value) => (selectedIndex = Number(value))}
        >{formatVariantLabel(activeVariant, effectiveDuration)}</Menu>
      {/if}
      {#if subtitles.length}
        <Toggle bind:checked={withSubtitles} label="Save {subtitles.length} subtitle {subtitles.length === 1 ? 'file' : 'files'}" />
      {/if}
      <button type="button" class="btn btn-primary" onclick={() => save(current.stream, current.probe, activeVariant)}>Download</button>
      <button type="button" class="btn btn-ghost" onclick={() => (choice = null)}>Cancel</button>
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
