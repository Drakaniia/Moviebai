<script lang="ts">
  import { goto } from "$app/navigation";
  import { tick } from "svelte";

  let {
    open,
    onClose,
  }: {
    open: boolean;
    onClose: () => void;
  } = $props();

  let quickQuery = $state("");
  let searchScope = $state<"all" | "movie" | "tv">("all");
  let searchInput = $state<HTMLInputElement | null>(null);

  $effect(() => {
    if (!open) return;
    tick().then(() => {
      searchInput?.focus();
      requestAnimationFrame(() => {
        if (open && document.activeElement !== searchInput) {
          searchInput?.focus();
        }
      });
    });
  });

  function submitSearch(event: SubmitEvent) {
    event.preventDefault();
    const q = quickQuery.trim();
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (searchScope !== "all") params.set("type", searchScope);
    const qs = params.toString();
    onClose();
    goto(qs ? `/search?${qs}` : "/search");
  }
</script>

<div id="of-search-panel" class="of-search-panel" class:is-open={open} aria-hidden={!open}>
  <form class="of-search-panel__form" onsubmit={submitSearch}>
    <div class="of-search-panel__line">
      <span class="of-search-panel__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.8-3.8" />
        </svg>
      </span>
      <input
        bind:this={searchInput}
        type="search"
        class="of-search-panel__input"
        bind:value={quickQuery}
        placeholder="What are you looking for?"
        aria-label="Search movies and TV shows"
      />
      <button
        type="button"
        class="of-search-panel__close"
        aria-label="Close search"
        onclick={onClose}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>

    <div class="of-search-panel__types" role="radiogroup" aria-label="Filter media type">
      <button
        type="button"
        role="radio"
        aria-checked={searchScope === "all"}
        class="scope-radio"
        class:is-active={searchScope === "all"}
        onclick={() => (searchScope = "all")}
      >
        <span class="radio-dot" aria-hidden="true"></span>
        Movies &amp; TV shows
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={searchScope === "movie"}
        class="scope-radio"
        class:is-active={searchScope === "movie"}
        onclick={() => (searchScope = "movie")}
      >
        <span class="radio-dot" aria-hidden="true"></span>
        Movies
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={searchScope === "tv"}
        class="scope-radio"
        class:is-active={searchScope === "tv"}
        onclick={() => (searchScope = "tv")}
      >
        <span class="radio-dot" aria-hidden="true"></span>
        TV Shows
      </button>
    </div>
  </form>
</div>

<style>
  .of-search-panel {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 60;
    padding-top: env(safe-area-inset-top, 0px);
    background: var(--bg-panel);
    color: var(--text);
    transform: translateY(-110%);
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition:
      transform 280ms cubic-bezier(0.22, 0.61, 0.36, 1),
      opacity 180ms ease,
      visibility 0s linear 280ms;
    will-change: transform, opacity;
  }

  .of-search-panel.is-open {
    transform: translateY(0);
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transition:
      transform 280ms cubic-bezier(0.22, 0.61, 0.36, 1),
      opacity 180ms ease,
      visibility 0s linear 0s;
  }

  .of-search-panel__form {
    max-width: 1440px;
    margin: 0 auto;
    padding: 0 clamp(18px, 3.2vw, 48px) 14px;
  }

  .of-search-panel__line {
    position: relative;
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 68px;
    border-bottom: 1px solid var(--border-strong);
    transition: border-color 160ms ease, box-shadow 160ms ease;
  }

  .of-search-panel__line:focus-within {
    border-bottom-color: var(--cyan);
    box-shadow: 0 2px 0 0 var(--cyan);
  }

  .of-search-panel__icon {
    display: inline-flex;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .of-search-panel__input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text);
    font-size: 1rem;
    font-weight: 400;
    line-height: 1.2;
    padding: 0;
  }

  .of-search-panel__input::placeholder { color: var(--text-muted); }

  .of-search-panel__close {
    width: 44px;
    height: 44px;
    border: 0;
    background: transparent;
    color: rgba(148, 163, 184, 0.82);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: color 160ms ease;
  }

  .of-search-panel__close:hover { color: var(--text); }

  .of-search-panel__types {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px 24px;
    padding: 14px 0 4px 34px;
  }

  .scope-radio {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    border: 0;
    background: transparent;
    padding: 2px 0;
    font-size: 0.86rem;
    color: var(--text-muted);
    transition: color 160ms ease;
  }

  .scope-radio:hover,
  .scope-radio.is-active { color: var(--text); }

  .radio-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    border: 1.5px solid rgba(148, 163, 184, 0.55);
    transition: border-color 180ms ease, background-color 180ms ease, box-shadow 180ms ease;
  }

  .scope-radio.is-active .radio-dot {
    border-color: var(--accent);
    background: var(--accent);
  }

  @media (max-width: 720px) {
    .of-search-panel__types { padding-left: 0; }
    .scope-radio { min-height: 44px; }
  }
</style>
