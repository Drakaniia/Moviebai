<script lang="ts">
  import MediaRow from "./MediaRow.svelte";
  import { HOME_COLLECTIONS, fetchHomeCollection } from "#lib/tmdb";
  import type { MediaItem } from "#lib/types";

  let { apiKey }: { apiKey: string } = $props();

  let selectedId = $state(HOME_COLLECTIONS[0].id);
  let items = $state<MediaItem[]>([]);
  let loading = $state(false);
  let error = $state("");
  let cache = new Map<string, MediaItem[]>();
  let lastKey = "";

  const active = $derived(
    HOME_COLLECTIONS.find((c) => c.id === selectedId) ?? HOME_COLLECTIONS[0],
  );

  $effect(() => {
    const key = apiKey.trim();
    if (key !== lastKey) {
      cache = new Map();
      lastKey = key;
    }

    const id = selectedId;
    const cached = cache.get(id);
    if (cached) {
      items = cached;
      loading = false;
      error = "";
      return;
    }

    let cancelled = false;
    loading = true;
    error = "";

    fetchHomeCollection(key, id)
      .then((list) => {
        if (cancelled) return;
        cache.set(id, list);
        items = list;
      })
      .catch((err) => {
        if (cancelled) return;
        error = err instanceof Error ? err.message : "Failed to load collection";
      })
      .finally(() => {
        if (!cancelled) loading = false;
      });

    return () => {
      cancelled = true;
    };
  });

  function onkey(event: KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const i = HOME_COLLECTIONS.findIndex((c) => c.id === selectedId);
    selectedId = HOME_COLLECTIONS[(i + step + HOME_COLLECTIONS.length) % HOME_COLLECTIONS.length].id;
    (event.currentTarget as HTMLElement)
      .querySelector<HTMLElement>('[aria-selected="true"]')
      ?.focus();
  }
</script>

<div class="collection-section" aria-busy={loading}>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="collection-pills" role="tablist" aria-label="Collections" onkeydown={onkey}>
    {#each HOME_COLLECTIONS as col (col.id)}
      <button
        type="button"
        role="tab"
        aria-selected={selectedId === col.id}
        tabindex={selectedId === col.id ? 0 : -1}
        onclick={() => (selectedId = col.id)}
      >
        {col.label}
      </button>
    {/each}
  </div>

  {#if error && items.length === 0}
    <p class="collection-error">{error}</p>
  {:else}
    <div class="collection-body" class:is-loading={loading}>
      <MediaRow title={active.label} {items} ranked={Boolean(active.ranked)} />
    </div>
  {/if}
</div>

<style>
  .collection-section {
    margin-top: 2rem;
  }

  .collection-pills {
    display: flex;
    align-items: center;
    gap: 8px;
    overflow-x: auto;
    scrollbar-width: none;
    padding-bottom: 4px;
  }

  .collection-pills::-webkit-scrollbar {
    display: none;
  }

  .collection-pills button {
    flex: 0 0 auto;
    min-height: 32px;
    padding: 0 0.9rem;
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    background: var(--bg-elevated);
    color: var(--text-secondary);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 150ms ease-out, color 150ms ease-out, border-color 150ms ease-out;
  }

  .collection-pills button:hover {
    color: var(--text);
    border-color: var(--cyan);
  }

  .collection-pills button[aria-selected="true"] {
    background: rgba(255, 255, 255, 0.92);
    border-color: transparent;
    color: #0b0f1a;
  }

  .collection-pills button:active {
    transform: scale(0.97);
  }

  .collection-body {
    transition: opacity 160ms ease-out;
  }

  .collection-body.is-loading {
    opacity: 0.55;
  }

  .collection-body :global(.of-browse-rail) {
    margin-top: 0.85rem;
  }

  .collection-error {
    margin: 0.75rem 0 0;
    color: var(--text-muted);
    font-size: 0.85rem;
  }

  @media (pointer: coarse) {
    .collection-pills button {
      min-height: 38px;
    }
  }
</style>
