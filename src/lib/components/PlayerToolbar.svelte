<script lang="ts">
  import { goto } from "$app/navigation";
  import Menu from "#lib/components/ui/Menu.svelte";
  import Toggle from "#lib/components/ui/Toggle.svelte";
  import { appStore } from "#lib/state.svelte";
  import { watchParty } from "#lib/watch-party.svelte";
  import type { StreamSource, SubtitleTrack } from "#lib/types";

  let {
    offline = false,
    allSources,
    activeSource,
    showServerPicker,
    hlsLevels,
    currentLevel,
    allSubtitles,
    activeSubIndex,
    showSubtitles,
    hasNextEpisode,
    onSelectSource,
    onSelectQuality,
    onSelectSubtitle,
    onSubtitleFile,
    onNextEpisode,
  }: {
    offline?: boolean;
    allSources: StreamSource[];
    activeSource: StreamSource | null;
    showServerPicker: boolean;
    hlsLevels: Array<{ index: number; label: string }>;
    currentLevel: number;
    allSubtitles: SubtitleTrack[];
    activeSubIndex: number;
    showSubtitles: boolean;
    hasNextEpisode: boolean;
    onSelectSource: (id: string) => void;
    onSelectQuality: (level: number) => void;
    onSelectSubtitle: (idx: number) => void;
    onSubtitleFile: (event: Event) => void;
    onNextEpisode?: () => void;
  } = $props();

  let joinCode = $state("");
  let fileInput = $state<HTMLInputElement>();
  let lastSub = 0;
  const tvMode = $derived(appStore.tvMode);

  function nextServer() {
    const index = allSources.findIndex((source) => source.id === activeSource?.id);
    const next = allSources[(index + 1) % allSources.length];
    if (next) onSelectSource(next.id);
  }

  function toggleSubtitles() {
    if (activeSubIndex >= 0) {
      lastSub = activeSubIndex;
      onSelectSubtitle(-1);
    } else {
      onSelectSubtitle(lastSub < allSubtitles.length ? lastSub : 0);
    }
  }

  function hostParty() {
    watchParty.host();
    if (!watchParty.code) return;
    const url = new URL(location.href);
    url.pathname = "/party";
    url.searchParams.set("room", watchParty.code);
    void goto(url.pathname + url.search);
  }

  function joinParty() {
    const code = joinCode.trim().toUpperCase();
    if (code) void goto(`/party?room=${encodeURIComponent(code)}`);
  }
</script>

<div class="toolbar">
  <div class="controls-right">
    {#if !offline && showServerPicker}
      <Menu
        label="Server"
        size="sm"
        selected={activeSource?.id}
        items={allSources.map((src) => ({ label: src.label, value: src.id }))}
        onselect={onSelectSource}
      >{activeSource?.label ?? "Server"}</Menu>
    {/if}

    {#if !offline && allSources.length > 1}
      <button type="button" class="btn btn-secondary next-btn" onclick={nextServer}>
        Next server ›
      </button>
    {/if}

    {#if !offline && hlsLevels.length > 1}
      <Menu
        label="Quality"
        size="sm"
        selected={String(currentLevel)}
        items={[{ label: "Auto", value: "-1" }, ...hlsLevels.map((l) => ({ label: l.label, value: String(l.index) }))]}
        onselect={(v) => onSelectQuality(Number(v))}
      >{currentLevel === -1 ? "Auto" : (hlsLevels.find((l) => l.index === currentLevel)?.label ?? "Quality")}</Menu>
    {/if}

    {#if activeSource && showSubtitles}
      <Toggle label="CC" checked={activeSubIndex >= 0} disabled={!allSubtitles.length} onchange={toggleSubtitles} />
      <Menu
        label="Subtitle language"
        size="sm"
        selected={String(activeSubIndex)}
        items={[
          ...allSubtitles.map((sub, idx) => ({ label: sub.label, value: String(idx) })),
          ...(tvMode ? [] : [{ label: "Load .srt / .vtt file…", value: "file" }]),
        ]}
        onselect={(v) => (v === "file" ? fileInput?.click() : onSelectSubtitle(Number(v)))}
      >{allSubtitles[activeSubIndex]?.label ?? "Subtitles"}</Menu>
      {#if !tvMode}
        <input bind:this={fileInput} type="file" accept=".srt,.vtt,text/vtt" onchange={onSubtitleFile} hidden />
      {/if}
    {/if}

    {#if !offline && !tvMode && activeSource && !watchParty.role}
      <form class="party" onsubmit={(e) => { e.preventDefault(); joinParty(); }}>
        <button type="button" class="btn btn-secondary" onclick={hostParty}>Watch party</button>
        <input bind:value={joinCode} maxlength="6" placeholder="Code" aria-label="Watch party code" />
        <button type="submit" class="btn btn-secondary" disabled={!joinCode.trim()}>Join</button>
      </form>
    {/if}

    {#if !offline && watchParty.role && activeSource?.kind === "embed"}
      <p class="party-note">Sync limited: this server can't share play/pause. Pick another server for full sync.</p>
    {/if}

    {#if !offline && hasNextEpisode && onNextEpisode}
      <button type="button" class="btn btn-secondary next-btn" onclick={onNextEpisode}>
        Next Ep ›
      </button>
    {/if}
  </div>
</div>

<style>
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.75rem;
    padding: 0.85rem 1rem;
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
    border: 1px solid var(--border);
  }

  .controls-right {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .party {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .party input {
    width: 5rem;
    text-transform: uppercase;
  }

  .party-note {
    margin: 0;
    color: var(--gold);
    font-size: 0.8rem;
  }

  .next-btn {
    min-height: 34px;
    padding: 0.35rem 0.75rem;
    font-size: 0.82rem;
  }

  @media (max-width: 640px) {
    .toolbar { padding: 0.75rem; gap: 0.65rem; }
    .controls-right { width: 100%; gap: 0.45rem; }
    .next-btn { min-height: 44px; }
  }
</style>
