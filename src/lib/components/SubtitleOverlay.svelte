<script lang="ts">
  import { cuesAt, type SubtitleCue } from "#lib/subtitles";

  let { cues, time }: { cues: SubtitleCue[]; time: number } = $props();

  const active = $derived(cuesAt(cues, time));
</script>

<!-- Drawn over the embed iframe, which Moviebai cannot inject subtitles into. -->
<div class="sub-overlay" aria-live="off">
  {#each active as cue (cue.start + cue.text)}
    <span class="cue">{cue.text}</span>
  {/each}
</div>

<style>
  .sub-overlay {
    position: absolute;
    left: 5%;
    right: 5%;
    bottom: 14%;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2em;
    pointer-events: none;
    font-size: clamp(0.85rem, 2.6vw, 1.6rem);
    line-height: 1.3;
    text-align: center;
  }

  :global(:fullscreen) .sub-overlay { font-size: clamp(1.1rem, 3vw, 2.4rem); }

  .cue {
    white-space: pre-line;
    padding: 0.1em 0.45em;
    border-radius: 0.2em;
    background: rgba(0, 0, 0, 0.72);
    color: #fff;
    text-shadow: 0 1px 2px #000;
  }
</style>
