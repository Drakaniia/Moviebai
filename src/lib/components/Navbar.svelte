<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { isTauriRuntime } from "$lib/proxy";
  import { appStore } from "$lib/state.svelte";

  let quickQuery = $state("");
  let searchScope = $state<"all" | "movie" | "tv">("all");
  let searchOpen = $state(false);
  let drawerOpen = $state(false);
  let lightMode = $state(false);
  let scrolled = $state(false);
  let isDesktop = $state(false);
  let isMaximized = $state(false);
  let searchInput = $state<HTMLInputElement | null>(null);

  const isWatchPage = $derived(page.url.pathname.startsWith("/watch"));
  const isHomePage = $derived(page.url.pathname === "/");

  $effect(() => {
    try {
      const saved = localStorage.getItem("moviebai_theme");
      if (saved === "light") {
        lightMode = true;
        document.documentElement.classList.add("light-mode");
      }
    } catch {}

    const onScroll = () => {
      scrolled = window.scrollY > 36;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    let unlistenResize: (() => void) | undefined;
    const isMobileOs = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isTauriRuntime() && !isMobileOs) {
      isDesktop = true;
      const win = getCurrentWindow();
      win.isMaximized().then((m) => (isMaximized = m)).catch(() => {});
      win.onResized(async () => {
        try {
          isMaximized = await win.isMaximized();
        } catch {}
      }).then((fn) => {
        unlistenResize = fn;
      }).catch(() => {});
    }

    return () => {
      window.removeEventListener("scroll", onScroll);
      unlistenResize?.();
    };
  });

  function toggleTheme() {
    lightMode = !lightMode;
    document.documentElement.classList.toggle("light-mode", lightMode);
    try {
      localStorage.setItem("moviebai_theme", lightMode ? "light" : "dark");
    } catch {}
  }

  function openSearch() {
    drawerOpen = false;
    searchOpen = !searchOpen;
    if (searchOpen) {
      queueMicrotask(() => searchInput?.focus());
    }
  }

  function openDrawer() {
    searchOpen = false;
    drawerOpen = !drawerOpen;
  }

  function closeOverlays() {
    searchOpen = false;
    drawerOpen = false;
  }

  function submitSearch(event: SubmitEvent) {
    event.preventDefault();
    const q = quickQuery.trim();
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (searchScope !== "all") params.set("type", searchScope);
    const qs = params.toString();
    closeOverlays();
    goto(qs ? `/search?${qs}` : "/search");
  }

  function navTo(path: string) {
    closeOverlays();
    goto(path);
  }

  function isActive(path: string): boolean {
    if (path === "/") return page.url.pathname === "/";
    return page.url.pathname.startsWith(path);
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape" && (searchOpen || drawerOpen)) closeOverlays();
  }}
/>

<header id="masthead" class="site-header of-site-header" class:is-scrolled={scrolled || !isHomePage}>
  <div class="of-topbar" data-tauri-drag-region>
    <div class="of-topbar__side of-topbar__side--left" data-tauri-drag-region>
      <button
        type="button"
        class="of-icon-button of-menu-toggle"
        aria-label="Open menu"
        aria-expanded={drawerOpen}
        onclick={openDrawer}
      >
        <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <line x1="4" y1="7" x2="20" y2="7" />
          <line x1="4" y1="12" x2="20" y2="12" />
          <line x1="4" y1="17" x2="20" y2="17" />
        </svg>
      </button>

      {#if !isHomePage}
        <a href="/" class="of-icon-button" aria-label="Home" title="Home">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
          </svg>
        </a>
      {/if}

      <a href="/search?type=movie" class="of-icon-button desktop-only" aria-label="Movies" title="Movies">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="M7 4v16M17 4v16M2 9h5M17 9h5M2 15h5M17 15h5" />
        </svg>
      </a>

      <a href="/search?type=tv" class="of-icon-button desktop-only" aria-label="TV Shows" title="TV Shows">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="2" y="7" width="20" height="14" rx="2" />
          <path d="m17 2-5 5-5-5" />
        </svg>
      </a>

      <a href="/watchlist" class="of-icon-button desktop-only" aria-label="My List" title="My List">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
        {#if appStore.watchlist.length > 0}
          <span class="badge-dot">{appStore.watchlist.length}</span>
        {/if}
      </a>
    </div>

    <div class="of-topbar__logo of-topbar-logo">
      <a href="/" class="navbar-brand" aria-label="Moviebai Home">
        <span>MOVIEBAI</span>
        {#if isWatchPage}
          <small class="brand-presents">PRESENTS</small>
        {/if}
      </a>
    </div>

    <div class="of-topbar__side of-topbar__side--right" data-tauri-drag-region>
      <a
        href="/profile"
        class="of-icon-button"
        onclick={closeOverlays}
        aria-label="Profile and Settings"
        title="Profile & Settings"
      >
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      </a>

      <button
        type="button"
        class="of-icon-button of-search-toggle"
        aria-label="Open search"
        aria-expanded={searchOpen}
        onclick={openSearch}
      >
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.8-3.8" />
        </svg>
      </button>

      <button
        type="button"
        class="of-icon-button of-theme-toggle"
        aria-label={lightMode ? "Switch to dark theme" : "Switch to light theme"}
        title={lightMode ? "Dark mode" : "Light mode"}
        onclick={toggleTheme}
      >
        {#if lightMode}
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
        {:else}
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
          </svg>
        {/if}
      </button>

      {#if isDesktop}
        <div class="of-window-controls" role="group" aria-label="Window controls">
          <button
            type="button"
            class="of-window-btn"
            aria-label="Minimize window"
            title="Minimize"
            onclick={() => getCurrentWindow().minimize()}
          >
            <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.25">
              <line x1="2" y1="6" x2="10" y2="6" />
            </svg>
          </button>
          <button
            type="button"
            class="of-window-btn"
            aria-label={isMaximized ? "Restore window" : "Maximize window"}
            title={isMaximized ? "Restore" : "Maximize"}
            onclick={() => getCurrentWindow().toggleMaximize()}
          >
            {#if isMaximized}
              <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.2">
                <rect x="2" y="3.5" width="6.5" height="6.5" rx="0.8" />
                <path d="M4 3.5V2.3A.8.8 0 0 1 4.8 1.5h4.9a.8.8 0 0 1 .8.8v4.9a.8.8 0 0 1-.8.8H8.5" />
              </svg>
            {:else}
              <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.2">
                <rect x="2" y="2" width="8" height="8" rx="1" />
              </svg>
            {/if}
          </button>
          <button
            type="button"
            class="of-window-btn of-window-btn--close"
            aria-label="Close window"
            title="Close"
            onclick={() => getCurrentWindow().close()}
          >
            <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round">
              <line x1="2.5" y1="2.5" x2="9.5" y2="9.5" />
              <line x1="9.5" y1="2.5" x2="2.5" y2="9.5" />
            </svg>
          </button>
        </div>
      {/if}
    </div>
  </div>
</header>

<!-- Slide-down Search Panel -->
<div id="of-search-panel" class="of-search-panel" class:is-open={searchOpen} aria-hidden={!searchOpen}>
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
        onclick={closeOverlays}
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

<!-- Slide-in Navigation Drawer -->
<aside id="of-drawer" class="of-drawer" class:is-open={drawerOpen} aria-hidden={!drawerOpen}>
  <div class="of-drawer__head">
    <button type="button" class="of-drawer__close" aria-label="Close menu" onclick={closeOverlays}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  </div>

  <nav class="of-drawer__nav" aria-label="Main Menu">
    <button type="button" class="drawer-link" class:is-active={isActive("/")} onclick={() => navTo("/")}>
      <span class="drawer-dot"></span>
      <span>HOME</span>
      <span class="drawer-chev">›</span>
    </button>
    <button type="button" class="drawer-link" onclick={() => navTo("/search?type=movie")}>
      <span class="drawer-dot"></span>
      <span>MOVIES</span>
      <span class="drawer-chev">›</span>
    </button>
    <button type="button" class="drawer-link" onclick={() => navTo("/search?type=tv")}>
      <span class="drawer-dot"></span>
      <span>TV SHOWS</span>
      <span class="drawer-chev">›</span>
    </button>
    <button type="button" class="drawer-link" class:is-active={isActive("/search")} onclick={() => navTo("/search")}>
      <span class="drawer-dot"></span>
      <span>EXPLORE &amp; GENRES</span>
      <span class="drawer-chev">›</span>
    </button>
    <button type="button" class="drawer-link" class:is-active={isActive("/watchlist")} onclick={() => navTo("/watchlist")}>
      <span class="drawer-dot"></span>
      <span>MY LIST {#if appStore.watchlist.length > 0}({appStore.watchlist.length}){/if}</span>
      <span class="drawer-chev">›</span>
    </button>
    <button
      type="button"
      class="drawer-link"
      class:is-active={isActive("/profile")}
      onclick={() => navTo("/profile")}
    >
      <span class="drawer-dot"></span>
      <span>PROFILE &amp; SETTINGS</span>
      <span class="drawer-chev">›</span>
    </button>
  </nav>
</aside>

<button
  type="button"
  class="of-ui-backdrop"
  class:is-open={searchOpen || drawerOpen}
  aria-label="Close overlay"
  tabindex={searchOpen || drawerOpen ? 0 : -1}
  onclick={closeOverlays}
></button>

<!-- Mobile bottom navigation -->
<nav class="mobile-tabs" aria-label="Mobile Navigation">
  <a href="/" class:active={isActive("/")}>
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
    </svg>
    <span>Home</span>
  </a>
  <a href="/search" class:active={isActive("/search")}>
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
    <span>Explore</span>
  </a>
  <a href="/watchlist" class:active={isActive("/watchlist")}>
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
    <span>My List</span>
  </a>
  <a href="/profile" class:active={isActive("/profile")}>
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
    <span>Profile</span>
  </a>
</nav>

<style>
  .of-site-header {
    position: fixed;
    top: 0;
    inset-inline: 0;
    z-index: 40;
    padding-top: env(safe-area-inset-top, 0px);
    background: linear-gradient(180deg, rgba(5, 8, 17, 0.72) 0%, rgba(5, 8, 17, 0) 100%);
    transition: background-color 240ms ease, backdrop-filter 240ms ease;
  }

  .of-site-header.is-scrolled {
    background: var(--bg-glass);
    backdrop-filter: blur(16px);
  }

  .of-topbar {
    width: 100%;
    min-height: var(--nav-height);
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 18px;
    padding: 0 clamp(16px, 3.2vw, 48px);
  }

  .of-topbar__side {
    display: flex;
    align-items: center;
    min-width: 0;
  }

  .of-topbar__side--left {
    justify-content: flex-start;
    gap: 8px;
  }

  .of-topbar__side--right {
    justify-content: flex-end;
    gap: 14px;
  }

  .of-topbar__logo {
    justify-self: center;
    text-align: center;
  }

  .navbar-brand {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    color: rgba(255, 255, 255, 0.96);
    font-family: Georgia, "Times New Roman", serif;
    font-size: clamp(1.25rem, 2.05vw, 1.9rem);
    font-weight: 500;
    line-height: 1;
    letter-spacing: 0.24em;
    text-indent: 0.24em;
    text-transform: uppercase;
    transition: text-shadow 280ms ease, opacity 220ms ease;
  }

  :global(html.light-mode) .of-site-header.is-scrolled .navbar-brand {
    color: #111827;
  }

  :global(html.light-mode) .of-site-header.is-scrolled .brand-presents {
    color: var(--text-muted);
  }

  .navbar-brand:hover {
    opacity: 0.85;
  }

  .brand-presents {
    margin-top: 4px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.34em;
    text-indent: 0.34em;
    color: rgba(241, 245, 249, 0.78);
  }

  .of-icon-button {
    position: relative;
    width: 42px;
    height: 42px;
    padding: 0;
    border: 0;
    background: transparent;
    color: rgba(255, 255, 255, 0.84);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    transition: color 180ms ease, transform 180ms ease;
  }

  :global(html.light-mode) .of-site-header.is-scrolled .of-icon-button {
    color: rgba(17, 24, 39, 0.82);
  }

  .of-icon-button:hover,
  .of-icon-button:focus-visible {
    color: #ffffff;
  }

  :global(html.light-mode) .of-site-header.is-scrolled .of-icon-button:hover,
  :global(html.light-mode) .of-site-header.is-scrolled .of-icon-button:focus-visible {
    color: #111827;
  }

  .badge-dot {
    position: absolute;
    top: 4px;
    right: 2px;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--accent);
    color: #fff;
    font-size: 10px;
    font-weight: 700;
    display: grid;
    place-items: center;
    line-height: 1;
  }

  /* Slide-down Search Panel — exact OnlyFlix 280ms cubic-bezier(.22,.61,.36,1) */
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
      visibility 280ms linear;
    will-change: transform, opacity;
  }

  .of-search-panel.is-open {
    transform: translateY(0);
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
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

  .of-search-panel__input::placeholder {
    color: var(--text-muted);
  }

  .of-search-panel__close,
  .of-drawer__close {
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

  .of-search-panel__close:hover,
  .of-drawer__close:hover {
    color: var(--text);
  }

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
  .scope-radio.is-active {
    color: var(--text);
  }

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

  /* Slide-in Left Drawer — exact OnlyFlix 320ms cubic-bezier(.22,.61,.36,1) */
  .of-drawer {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 70;
    width: min(460px, 92vw);
    height: 100dvh;
    padding-top: env(safe-area-inset-top, 0px);
    padding-bottom: env(safe-area-inset-bottom, 0px);
    background: var(--bg-panel);
    color: var(--text);
    display: flex;
    flex-direction: column;
    transform: translateX(-104%);
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition:
      transform 320ms cubic-bezier(0.22, 0.61, 0.36, 1),
      opacity 180ms ease,
      visibility 320ms linear;
    will-change: transform, opacity;
  }

  .of-drawer.is-open {
    transform: translateX(0);
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
  }

  .of-drawer__head {
    min-height: 78px;
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
  }

  .of-drawer__nav {
    flex: 1;
    overflow-y: auto;
    padding: 12px 34px 32px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .drawer-link {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 44px;
    padding: 12px 6px;
    border: 0;
    background: transparent;
    color: var(--text-secondary);
    font-size: 0.82rem;
    font-weight: 500;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    text-align: left;
    transition: color 180ms ease, transform 180ms ease;
  }

  .drawer-link:hover,
  .drawer-link.is-active {
    color: var(--text);
    transform: translateX(4px);
  }

  .drawer-dot {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: rgba(91, 124, 255, 0.65);
    flex-shrink: 0;
    transition: background-color 180ms ease, box-shadow 180ms ease;
  }

  .drawer-link:hover .drawer-dot,
  .drawer-link.is-active .drawer-dot {
    background: var(--cyan);
  }

  .drawer-chev {
    margin-left: auto;
    font-size: 1.1rem;
    opacity: 0.75;
  }

  .of-ui-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    border: 0;
    padding: 0;
    background: rgba(5, 8, 17, 0.62);
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition: opacity 220ms ease, visibility 220ms linear;
  }

  .of-ui-backdrop.is-open {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
  }

  .mobile-tabs {
    display: none;
  }

  @media (max-width: 720px), (pointer: coarse) {
    .of-window-controls {
      display: none;
    }
  }

  @media (max-width: 720px) {
    .desktop-only {
      display: none;
    }

    .of-topbar {
      padding: 0 12px;
      gap: 8px;
    }

    .of-topbar__side--right {
      gap: 4px;
    }

    .of-search-panel__types {
      padding-left: 0;
    }

    .of-icon-button {
      width: 44px;
      height: 44px;
    }

    .scope-radio {
      min-height: 44px;
    }

    .mobile-tabs {
      position: fixed;
      bottom: 0;
      inset-inline: 0;
      z-index: 40;
      height: calc(var(--mobile-tab-height) + env(safe-area-inset-bottom, 0px));
      padding-bottom: env(safe-area-inset-bottom, 0px);
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      background: var(--bg-glass);
      backdrop-filter: blur(18px);
      border-top: 1px solid var(--border);
    }

    .mobile-tabs a {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.2rem;
      min-height: 44px;
      touch-action: manipulation;
      background: transparent;
      border: 0;
      color: var(--text-muted);
      font-size: 0.7rem;
      font-weight: 600;
    }

    .mobile-tabs a.active {
      color: var(--text);
    }
  }

  @media (max-width: 480px) {
    .navbar-brand {
      font-size: clamp(1rem, 4.4vw, 1.25rem);
      letter-spacing: 0.16em;
      text-indent: 0.16em;
    }
  }

  .of-window-controls {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-left: 6px;
    padding-left: 10px;
    border-left: 1px solid rgba(255, 255, 255, 0.14);
  }

  :global(html.light-mode) .of-site-header.is-scrolled .of-window-controls {
    border-left-color: rgba(17, 24, 39, 0.14);
  }

  .of-window-btn {
    width: 30px;
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: rgba(255, 255, 255, 0.78);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background-color 150ms ease, color 150ms ease;
  }

  :global(html.light-mode) .of-site-header.is-scrolled .of-window-btn {
    color: rgba(17, 24, 39, 0.78);
  }

  .of-window-btn:hover,
  .of-window-btn:focus-visible {
    background: rgba(255, 255, 255, 0.12);
    color: #ffffff;
  }

  :global(html.light-mode) .of-site-header.is-scrolled .of-window-btn:hover,
  :global(html.light-mode) .of-site-header.is-scrolled .of-window-btn:focus-visible {
    background: rgba(17, 24, 39, 0.08);
    color: #111827;
  }

  .of-window-btn--close:hover,
  .of-window-btn--close:focus-visible {
    background: rgba(239, 68, 68, 0.85);
    color: #ffffff;
  }
</style>
