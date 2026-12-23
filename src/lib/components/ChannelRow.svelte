<script lang="ts">
  import { mediaImageUrl } from "#lib/image-cache.svelte";
  import { appStore } from "#lib/state.svelte";
  import type { ChannelItem } from "#lib/tmdb";

  let { channels }: { channels: ChannelItem[] } = $props();

  let scroller = $state<HTMLDivElement | null>(null);
  let failedIds = $state<Record<string, boolean>>({});
  const tvMode = $derived(appStore.tvMode);

  function nudge(direction: -1 | 1) {
    if (!scroller) return;
    scroller.scrollBy({
      left: direction * Math.max(260, scroller.clientWidth * 0.75),
      behavior: tvMode ? "instant" : "smooth",
    });
  }

  function channelHref(channel: ChannelItem): string {
    const params = new URLSearchParams();
    if (channel.providerId) params.set("provider", String(channel.providerId));
    if (channel.companyId) params.set("company", String(channel.companyId));
    params.set("channel", channel.name);
    return `/search?${params.toString()}`;
  }
</script>

{#if channels.length > 0}
  <div class="of-browse-rail channels-rail">
    <div class="of-browse-rail__head">
      <h2 class="of-browse-rail__title">Explore Channels</h2>

      {#if !tvMode}
        <div class="of-browse-rail__arrows">
          <button
            type="button"
            class="of-browse-rail__arrow"
            aria-label="Scroll Explore Channels left"
            onclick={() => nudge(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            class="of-browse-rail__arrow"
            aria-label="Scroll Explore Channels right"
            onclick={() => nudge(1)}
          >
            ›
          </button>
        </div>
      {/if}
    </div>

    <div class="channels-viewport" bind:this={scroller}>
      {#each channels as channel (channel.id)}
        {@const logoUrl = !failedIds[channel.id]
          ? (channel.localLogo ?? mediaImageUrl(channel.logoPath, "w342", "w185", tvMode, 128))
          : null}
        <a class="channel-card" href={channelHref(channel)} aria-label="Explore {channel.name}">
          <div class="channel-box" class:is-company={Boolean(channel.companyId)}>
            {#if logoUrl}
              <img
                src={logoUrl}
                alt={channel.name}
                width="104"
                height="104"
                loading="lazy"
                decoding="async"
                onerror={() => {
                  failedIds = { ...failedIds, [channel.id]: true };
                }}
              />
            {:else}
              <span class="channel-monogram">{channel.monogram}</span>
            {/if}
          </div>
          <span class="channel-name">{channel.name}</span>
        </a>
      {/each}
    </div>
  </div>
{/if}

<style>
  .channels-rail {
    margin-top: 2rem;
  }

  .of-browse-rail__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.75rem;
    min-height: 28px;
  }

  .of-browse-rail__title {
    margin: 0;
    color: var(--text);
    font-size: 13px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0.105em;
    text-transform: uppercase;
  }

  .of-browse-rail__arrows {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .of-browse-rail__arrow {
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    background: var(--bg-elevated);
    color: var(--text-secondary);
    font-size: 1.1rem;
    line-height: 1;
    display: grid;
    place-items: center;
    transition: color 160ms ease, border-color 160ms ease, background-color 160ms ease;
  }

  .of-browse-rail__arrow:hover {
    color: var(--text);
    border-color: var(--cyan);
    background: rgba(91, 124, 255, 0.2);
  }

  .channels-viewport {
    display: flex;
    gap: 12px;
    overflow-x: auto;
    scroll-snap-type: x proximity;
    scrollbar-width: none;
    padding-block: 4px;
  }

  .channels-viewport::-webkit-scrollbar {
    display: none;
  }

  .channel-card {
    flex: 0 0 104px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    text-decoration: none;
    scroll-snap-align: start;
    color: rgba(226, 232, 240, 0.78);
    transition: transform 180ms ease, color 180ms ease;
  }

  .channel-card:hover {
    transform: translateY(-3px);
    color: #ffffff;
  }

  .channel-box {
    width: 104px;
    height: 104px;
    border-radius: 14px;
    overflow: hidden;
    background: #171920;
    border: 1px solid rgba(148, 163, 184, 0.14);
    display: grid;
    place-items: center;
    transition: border-color 180ms ease, box-shadow 180ms ease;
  }

  .channel-card:hover .channel-box {
    border-color: rgba(0, 207, 255, 0.5);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
  }

  .channel-box img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .channel-box.is-company {
    padding: 14px;
    background: #ffffff;
  }

  .channel-box.is-company img {
    object-fit: contain;
  }

  .channel-monogram {
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    color: rgba(248, 250, 252, 0.9);
    text-align: center;
    padding-inline: 8px;
  }

  .channel-name {
    font-size: 0.78rem;
    font-weight: 500;
    line-height: 1.2;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  @media (max-width: 600px) {
    .of-browse-rail__arrows {
      display: none;
    }

    .channel-card {
      flex: 0 0 88px;
    }

    .channel-box {
      width: 88px;
      height: 88px;
      border-radius: 12px;
    }
  }
</style>
