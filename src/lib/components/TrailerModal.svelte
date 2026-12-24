<script lang="ts">
  import { appStore } from "#lib/state.svelte";
  import { fetchTrailerKey } from "#lib/tmdb";
  import type { MediaItem } from "#lib/types";

  let {
    item = $bindable<MediaItem | null>(null),
  }: {
    item: MediaItem | null;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let trailerKey = $state<string | null>(null);
  let loading = $state(false);

  $effect(() => {
    const active = item;
    if (!dialog) return;
    if (active && !dialog.open) dialog.showModal();
    else if (!active && dialog.open) dialog.close();
  });

  $effect(() => {
    const active = item;
    if (!active) {
      trailerKey = null;
      loading = false;
      return;
    }
    if (active.trailerKey) {
      trailerKey = active.trailerKey;
      loading = false;
      return;
    }
    let cancelled = false;
    loading = true;
    trailerKey = null;
    fetchTrailerKey(appStore.apiKey, active.mediaType, active.id)
      .then((key) => {
        if (!cancelled) trailerKey = key;
      })
      .catch(() => {
        if (!cancelled) trailerKey = null;
      })
      .finally(() => {
        if (!cancelled) loading = false;
      });
    return () => {
      cancelled = true;
    };
  });

  function close() {
    item = null;
  }
</script>

<dialog
  bind:this={dialog}
  class="trailer-modal material"
  aria-label={item ? `${item.title} trailer` : "Trailer"}
  onclose={close}
  onclick={(e) => e.target === dialog && close()}
>
  <div class="trailer-head">
    <h2>{item?.title ?? "Trailer"}</h2>
    <button type="button" class="btn btn-ghost btn-sm btn-icon" aria-label="Close trailer" onclick={close}>✕</button>
  </div>

  <div class="trailer-frame-wrap">
    {#if loading}
      <div class="trailer-state">Loading trailer...</div>
    {:else if trailerKey}
      {#key trailerKey}
        <iframe
          src="https://www.youtube-nocookie.com/embed/{trailerKey}?autoplay=1&rel=0&modestbranding=1"
          title="{item?.title ?? 'Trailer'} video"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowfullscreen
        ></iframe>
      {/key}
    {:else}
      <div class="trailer-state">No trailer available for this title yet.</div>
    {/if}
  </div>
</dialog>

<style>
  .trailer-modal {
    width: min(920px, calc(100vw - 2rem));
    padding: 1rem;
    border-radius: 18px;
    color: var(--text);
  }
  .trailer-modal::backdrop {
    background: rgba(5, 8, 17, 0.78);
  }
  .trailer-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 0.75rem;
  }
  .trailer-head h2 {
    margin: 0;
    font-size: 1.05rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .trailer-frame-wrap {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: 12px;
    overflow: hidden;
    background: #000;
  }
  .trailer-frame-wrap iframe {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
  }
  .trailer-state {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    color: var(--text-muted);
    font-size: 0.9rem;
    padding: 1rem;
    text-align: center;
  }
</style>
