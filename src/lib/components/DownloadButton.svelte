<script lang="ts">
  import { onMount } from "svelte";
  import DownloadStatus from "#lib/components/DownloadStatus.svelte";
  import Menu from "#lib/components/ui/Menu.svelte";
  import Toggle from "#lib/components/ui/Toggle.svelte";
  import { formatVariantLabel, pickPreferredVariant } from "#lib/download-stats";
  import {
    downloads,
    downloadSize,
    type DownloadItem,
    type DownloadSubtitle,
    type MediaStream,
    type Variant,
  } from "#lib/downloads.svelte";
  import { appStore } from "#lib/state.svelte";
  import type { StreamSource, SubtitleTrack } from "#lib/types";

  let {
    item,
    source,
    duration,
    onlineSubtitle = null,
    subtitleTracks = [],
    activeSubtitleUrl = null,
  }: {
    item: DownloadItem;
    source: StreamSource | null;
    duration?: number;
    onlineSubtitle?: string | null;
    subtitleTracks?: SubtitleTrack[];
    activeSubtitleUrl?: string | null;
  } = $props();

  type Probe = Awaited<ReturnType<typeof downloads.probe>>;

  const UNSUPPORTED = "This server's stream can't be downloaded. Try another server.";
  const entry = $derived(downloads.entries[item.key]);
  // Direct sources are downloadable as-is; embeds probe captured playlists (newest first, preferring masters).
  const candidates = $derived<MediaStream[]>(
    source && source.kind !== "embed"
      ? [{ url: source.url, headers: source.headers ?? {}, kind: source.kind === "hls" ? "hls" : "file" }]
      : downloads.capturedStreams,
  );
  const effectiveDuration = $derived(duration && duration > 0 ? duration : item.durationSeconds);

  function collectSubtitles(variant?: Variant): DownloadSubtitle[] {
    const byUrl = new Map<string, DownloadSubtitle>();
    const push = (sub: DownloadSubtitle) => {
      if (!/^https?:/i.test(sub.url)) return;
      const existing = byUrl.get(sub.url);
      if (existing) {
        if (!existing.lang && sub.lang) existing.lang = sub.lang;
        if (!existing.label && sub.label) existing.label = sub.label;
        if (sub.default) existing.default = true;
        return;
      }
      byUrl.set(sub.url, { ...sub });
    };
    for (const track of source?.subtitles ?? []) {
      push({ url: track.url, lang: track.lang || undefined, label: track.label || undefined, default: track.default });
    }
    for (const track of subtitleTracks) {
      push({ url: track.url, lang: track.lang || undefined, label: track.label || undefined, default: track.default });
    }
    for (const sub of variant?.subtitles ?? []) {
      push(sub);
    }
    for (const url of downloads.capturedSubtitles) {
      push({ url });
    }
    if (onlineSubtitle) push({ url: onlineSubtitle });

    const list = [...byUrl.values()];
    if (!list.length) return list;
    const preferredLang = (appStore.settings.subtitleLanguage ?? "").toLowerCase();
    const defaultUrl =
      (activeSubtitleUrl && byUrl.has(activeSubtitleUrl) ? activeSubtitleUrl : null) ??
      (onlineSubtitle && byUrl.has(onlineSubtitle) ? onlineSubtitle : null) ??
      (preferredLang ? list.find((s) => s.lang?.toLowerCase() === preferredLang)?.url : null) ??
      list.find((s) => s.default)?.url ??
      list[0].url;
    return list.map((s) => ({ ...s, default: s.url === defaultUrl }));
  }

  const subtitles = $derived(collectSubtitles());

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
      const picked = pickPreferredVariant(probe.variants, pref);
      const index = Math.max(0, probe.variants.indexOf(picked));
      const variantSubs = collectSubtitles(probe.variants[index]);
      const needsChoice = variantSubs.length > 0 || (probe.variants.length > 1 && pref === "ask");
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
      const subs = withSubtitles ? collectSubtitles(variant) : [];
      await downloads.start(item, stream, probe, variant, subs);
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
    {@const activeSubs = collectSubtitles(activeVariant)}
    <div class="choice" role="group" aria-label="Download options">
      {#if current.probe.variants.length > 1}
        <Menu
          label="Download quality"
          selected={String(selectedIndex)}
          items={current.probe.variants.map((v, i) => ({
            label: formatVariantLabel(v, effectiveDuration),
            value: String(i),
          }))}
          onselect={(value) => (selectedIndex = Number(value))}
        >{formatVariantLabel(activeVariant, effectiveDuration)}</Menu>
      {/if}
      {#if activeSubs.length}
        <Toggle bind:checked={withSubtitles} label="Embed {activeSubs.length} subtitle {activeSubs.length === 1 ? 'track' : 'tracks'}" />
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
