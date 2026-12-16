<script lang="ts">
  import type { ClockSnapshot } from "#lib/embed-clock";

  let {
    state,
    onNudge,
    onToggle,
  }: {
    state: ClockSnapshot;
    onNudge: (seconds: number) => void;
    onToggle: () => void;
  } = $props();

  function clock(seconds: number): string {
    const s = Math.floor(seconds);
    const hms = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
    return (hms[0] ? hms : hms.slice(1)).map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, "0"))).join(":");
  }

  const offsetLabel = $derived(`${state.offset >= 0 ? "+" : ""}${state.offset.toFixed(1)}s`);
</script>

<div class="sub-sync" role="group" aria-label="Subtitle timing">
  {#if !state.synced}
    <button type="button" class="btn btn-secondary" onclick={onToggle}>
      {state.running ? "Pause subtitles" : "Start subtitles"}
    </button>
    <span class="time" aria-label="Subtitle clock">{clock(state.time)}</span>
  {/if}
  <span class="label">Sync</span>
  <button type="button" class="btn btn-secondary" onclick={() => onNudge(-10)} aria-label="Subtitles 10 seconds earlier">−10s</button>
  <button type="button" class="btn btn-secondary" onclick={() => onNudge(-0.5)} aria-label="Subtitles half a second earlier">−0.5s</button>
  <span class="time">{offsetLabel}</span>
  <button type="button" class="btn btn-secondary" onclick={() => onNudge(0.5)} aria-label="Subtitles half a second later">+0.5s</button>
  <button type="button" class="btn btn-secondary" onclick={() => onNudge(10)} aria-label="Subtitles 10 seconds later">+10s</button>
  {#if !state.synced}
    <p class="hint">This server doesn't share its playback time. Start subtitles when the video starts, then nudge them into sync.</p>
  {/if}
</div>

<style>
  .sub-sync {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.4rem;
    font-size: 0.8rem;
  }

  .sub-sync .btn {
    min-height: 34px;
    padding: 0.3rem 0.6rem;
    font-size: 0.8rem;
  }

  .label { color: var(--text-muted, #aaa); font-weight: 600; }
  .time { font-variant-numeric: tabular-nums; min-width: 3.5rem; text-align: center; }

  .hint {
    flex-basis: 100%;
    margin: 0;
    text-align: right;
    color: var(--gold);
  }

  @media (max-width: 640px) {
    .sub-sync .btn { min-height: 44px; }
  }
</style>
