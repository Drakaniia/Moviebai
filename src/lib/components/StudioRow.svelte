<script lang="ts">
  import { tick } from "svelte";
  import { appStore } from "#lib/state.svelte";
  import { FEATURED_STUDIOS, getStudio, searchStudios, type Studio } from "#lib/studios";

  let { home = false, companyIds = $bindable([]) }: {
    home?: boolean;
    companyIds?: number[];
  } = $props();

  const demo = { id: 6908, name: "Blender Foundation", logo: null };
  const featured = $derived(appStore.apiKey.trim() ? FEATURED_STUDIOS : [demo]);
  let query = $state("");
  let term = $derived(query.trim());
  let remote = $state<Studio[]>([]);
  let nextPage = $state<number>();
  let searching = $state(false);
  let failed = $state(false);
  let failedLogos = $state<Record<number, boolean>>({});
  let names = $state<Record<number, string>>(Object.fromEntries(
    [...FEATURED_STUDIOS, demo].map((s) => [s.id, s.name]),
  ));
  let rail: HTMLDivElement;
  let width = $state(0);
  let contentWidth = $state(0);
  let offset = $state(0);

  const studios = $derived.by(() => {
    if (!term) return featured;
    const matches = new Map<number, Studio>();
    for (const s of featured) {
      if (s.name.toLowerCase().includes(term.toLowerCase())) matches.set(s.id, s);
    }
    for (const s of remote) {
      matches.set(s.id, featured.find((f) => f.id === s.id) ?? s);
    }
    return [...matches.values()];
  });

  $effect(() => {
    const key = appStore.apiKey;
    if (!key.trim()) return;
    for (const id of companyIds) {
      if (names[id]) continue;
      names[id] = `Studio #${id}`;
      getStudio(key, id).then((s) => (names[id] = s.name)).catch(() => {});
    }
  });

  $effect(() => {
    const key = appStore.apiKey;
    const value = term;
    rail.scrollLeft = 0;
    remote = [];
    nextPage = undefined;
    failed = false;
    searching = Boolean(value && key.trim());
    if (!value || !key.trim()) return;
    const timer = setTimeout(() => loadStudios(1), 250);
    return () => {
      request++;
      clearTimeout(timer);
    };
  });

  let request = 0;
  async function loadStudios(page: number) {
    const current = ++request;
    searching = true;
    failed = false;
    try {
      const results = await searchStudios(appStore.apiKey, term, page);
      if (current !== request) return;
      const start = studios.length;
      remote = [...remote, ...results.studios];
      nextPage = results.hasMore ? page + 1 : undefined;
      if (page > 1) {
        await tick();
        rail.querySelectorAll<HTMLButtonElement>("[aria-pressed]")[start]?.focus();
      }
    } catch {
      if (current === request) failed = true;
    } finally {
      if (current === request) searching = false;
    }
  }

  function toggle(studio: Studio) {
    names[studio.id] = studio.name;
    if (companyIds.includes(studio.id)) remove(studio.id);
    else companyIds = [...companyIds, studio.id];
  }

  function remove(id: number) {
    companyIds = companyIds.filter((value) => value !== id);
  }
</script>

{#snippet mark(studio: Studio)}
  {#if studio.logo && !failedLogos[studio.id]}
    <img
      src={studio.logo}
      class:remote={!studio.logo.startsWith("/studios/")}
      alt=""
      loading="lazy"
      onerror={() => (failedLogos[studio.id] = true)}
    />
    {#if term}<span>{studio.name}</span>{/if}
  {:else}
    <span>{studio.name}</span>
  {/if}
{/snippet}

<section class:home aria-label="Production studios">
  <div class="heading">
    <h2>{home ? "Explore Studios" : "Studios"}</h2>
    {#if !home && appStore.apiKey.trim()}
      <label>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
        <input type="search" aria-label="Search studios" placeholder="Search studios" bind:value={query} />
      </label>
    {/if}
    {#if !appStore.tvMode && contentWidth > width}
      <div class="arrows">
        {#each [-1, 1] as direction}
          <button
            type="button"
            aria-label={direction < 0 ? "Previous studios" : "Next studios"}
            disabled={direction < 0 ? offset <= 1 : offset + width >= contentWidth - 1}
            onclick={() => rail.scrollBy({ left: direction * width * 0.8 })}
          >{direction < 0 ? "‹" : "›"}</button>
        {/each}
      </div>
    {/if}
  </div>

  <div class="rail" bind:this={rail} bind:clientWidth={width} onscroll={() => (offset = rail.scrollLeft)}>
    <div class="logos" class:searching={!!term} bind:clientWidth={contentWidth}>
      {#each studios as studio (studio.id)}
        {#if home}
          <a class="chip" href="/search?type=movie&company={studio.id}" aria-label={studio.name} title={studio.name}>
            {@render mark(studio)}
          </a>
        {:else}
          <button
            class="chip"
            type="button"
            aria-label={studio.name}
            title={studio.name}
            aria-pressed={companyIds.includes(studio.id)}
            onclick={() => toggle(studio)}
          >
            {@render mark(studio)}
          </button>
        {/if}
      {/each}
      {#if nextPage && !searching}
        {@const page = nextPage}
        <button class="chip" type="button" onclick={() => loadStudios(page)}>More studios</button>
      {/if}
      {#if searching || failed || !studios.length}
        <span class="status" role="status">
          {searching ? "Searching studios…" : failed ? "Studio search unavailable" : "No studios found"}
        </span>
      {/if}
    </div>
  </div>

  {#if companyIds.length}
    <div class="selected">
      {#each companyIds as id (id)}
        {@const name = names[id] ?? `Studio #${id}`}
        <button type="button" aria-label="Remove {name}" onclick={() => remove(id)}>{name} ×</button>
      {/each}
      <button type="button" class="clear" aria-label="Clear all studios" onclick={() => (companyIds = [])}>Clear all</button>
    </div>
  {/if}
</section>

<style>
  .home { margin-top: 2rem; }
  .heading, .arrows, label, .logos, .selected {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .heading { margin-bottom: 6px; }
  h2 {
    margin: 0;
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 0.105em;
  }
  label {
    background: var(--bg-panel);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding-inline: 10px;
    color: var(--text-muted);
    min-width: 0;
  }
  label:focus-within { border-color: var(--cyan); }
  input {
    background: transparent;
    border: 0;
    outline: none;
    padding: 0;
    color: var(--text);
    font-size: 0.84rem;
    height: 34px;
    width: 148px;
    min-width: 0;
    color-scheme: dark;
  }
  input::placeholder { color: var(--text-muted); }
  .arrows { margin-left: auto; }
  button, .chip {
    background: var(--bg-elevated);
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    color: var(--text-secondary);
    transition: border-color 160ms ease, background-color 160ms ease;
  }
  .arrows button {
    width: 28px;
    height: 28px;
    padding: 0;
    font-size: 1.1rem;
    line-height: 1;
  }
  .arrows button:disabled { opacity: 0.4; }
  .rail {
    overflow-x: auto;
    scrollbar-width: none;
    scroll-snap-type: x proximity;
    margin-inline: -5px;
    scroll-padding-inline: 5px;
  }
  @media (prefers-reduced-motion: no-preference) {
    .rail { scroll-behavior: smooth; }
  }
  .logos { width: max-content; padding: 5px; }
  .chip {
    scroll-snap-align: start;
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    place-items: center;
    width: 112px;
    height: 64px;
    padding: 10px 14px;
    border-radius: 10px;
    border-color: var(--border);
    font-size: 12px;
    font-weight: 600;
    text-align: center;
  }
  .home .chip { width: 148px; height: 84px; padding: 14px 20px; }
  .chip img {
    width: 100%;
    height: 100%;
    min-height: 0;
    min-width: 0;
    object-fit: contain;
    filter: brightness(0) invert(1);
    opacity: 0.85;
  }
  /* Search results can include opaque artwork. Preserve its internal contrast. */
  .chip img.remote { filter: grayscale(1) invert(1); }
  .chip span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .searching .chip { width: 148px; height: 80px; padding: 8px; gap: 4px; }
  .searching img { height: 40px; max-width: 90px; }
  .status { color: var(--text-muted); font-size: 0.85rem; line-height: 80px; }
  button:enabled:hover, .chip:hover, .chip[aria-pressed="true"] {
    border-color: var(--cyan);
    background: rgba(91, 124, 255, 0.18);
  }
  .chip:hover img, .chip[aria-pressed="true"] img { opacity: 1; }
  .chip[aria-pressed="true"]::after {
    content: "✓";
    position: absolute;
    top: 3px;
    right: 3px;
    width: 16px;
    line-height: 16px;
    border-radius: 50%;
    background: var(--cyan);
    color: var(--bg);
    font-weight: 800;
  }
  .selected { flex-wrap: wrap; margin-top: 6px; gap: 6px; }
  .selected button {
    font-size: 0.8rem;
    padding: 4px 10px;
    overflow-wrap: anywhere;
  }
  .selected .clear { background: transparent; border-color: transparent; color: var(--cyan); }
  @media (max-width: 600px) {
    .arrows { display: none; }
    input { height: 42px; font-size: 1rem; }
    .selected button { min-height: 44px; }
    .chip { width: 96px; padding-inline: 10px; }
    .home .chip { width: 122px; height: 74px; }
  }
</style>
