<script lang="ts">
  import { appStore } from "#lib/state.svelte";
  import { fetchMovieQuality, getCachedMovieQuality, tvQuality } from "#lib/tmdb";
  import type { MediaItem, QualityStatus } from "#lib/types";

  let { item, class: className = "" }: { item: MediaItem; class?: string } = $props();

  let fetched = $state<QualityStatus | undefined>(undefined);

  const quality = $derived.by<QualityStatus>(() => {
    if (item.quality !== undefined) return item.quality;
    if (item.isDemo) return "hd";
    if (item.mediaType === "tv") return tvQuality(item.releaseDate);
    if (fetched !== undefined) return fetched;
    return getCachedMovieQuality(item.id) ?? null;
  });

  $effect(() => {
    const { id, mediaType, releaseDate, isDemo, quality: preset } = item;
    const key = appStore.apiKey;
    fetched = undefined;

    if (preset !== undefined || isDemo || mediaType !== "movie") return;
    const cached = getCachedMovieQuality(id);
    if (cached !== undefined) {
      fetched = cached;
      return;
    }

    let cancelled = false;
    fetchMovieQuality(key, id, releaseDate).then((status) => {
      if (!cancelled) fetched = status;
    });
    return () => {
      cancelled = true;
    };
  });
</script>

{#if quality === "hd"}
  <span class="of-quality-badge of-quality-badge--hd {className}">HD</span>
{:else if quality === "cam"}
  <span class="of-quality-badge of-quality-badge--cam {className}" title="Theatrical / CAM release">CAM</span>
{/if}
