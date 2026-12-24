<script lang="ts">
  import NavbarDrawer from "#lib/components/NavbarDrawer.svelte";
  import NavbarSearchPanel from "#lib/components/NavbarSearchPanel.svelte";
  import { tooltip } from "#lib/components/ui/tooltip";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { isTauriRuntime } from "#lib/proxy";
  import { appStore } from "#lib/state.svelte";

  let searchOpen = $state(false);
  let drawerOpen = $state(false);
  let scrolled = $state(false);
  let isDesktop = $state(false);
  let isMaximized = $state(false);

  const isHomePage = $derived(page.url.pathname === "/");

  $effect(() => {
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

  function openSearch() {
    drawerOpen = false;
    searchOpen = !searchOpen;
  }

  function openDrawer() {
    searchOpen = false;
    drawerOpen = !drawerOpen;
  }

  function closeOverlays() {
    searchOpen = false;
    drawerOpen = false;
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
        <a href="/" class="of-icon-button" aria-label="Home" use:tooltip={"Home"}>
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
          </svg>
        </a>
      {/if}

      <a href="/search?type=movie" class="of-icon-button desktop-only" aria-label="Movies" use:tooltip={"Movies"}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="M7 4v16M17 4v16M2 9h5M17 9h5M2 15h5M17 15h5" />
        </svg>
      </a>

      <a href="/search?type=tv" class="of-icon-button desktop-only" aria-label="TV Shows" use:tooltip={"TV Shows"}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="2" y="7" width="20" height="14" rx="2" />
          <path d="m17 2-5 5-5-5" />
        </svg>
      </a>

      <a href="/upcoming" class="of-icon-button desktop-only" aria-label="Upcoming" use:tooltip={"Upcoming"}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </a>

      <a href="/watchlist" class="of-icon-button desktop-only" aria-label="My List" use:tooltip={"My List"}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
        {#if appStore.watchlist.length > 0}
          <span class="badge-dot">{appStore.watchlist.length}</span>
        {/if}
      </a>
    </div>

    <div class="of-topbar__side of-topbar__side--right" data-tauri-drag-region>
      <a
        href="/profile"
        class="of-icon-button"
        onclick={closeOverlays}
        aria-label="Profile and Settings"
        use:tooltip={"Profile & Settings"}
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

      {#if isDesktop}
        <div class="of-window-controls" role="group" aria-label="Window controls">
          <button
            type="button"
            class="of-window-btn"
            aria-label="Minimize window"
            use:tooltip={"Minimize"}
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
            use:tooltip={isMaximized ? "Restore" : "Maximize"}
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
            use:tooltip={"Close"}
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

<NavbarSearchPanel open={searchOpen} onClose={closeOverlays} />
<NavbarDrawer open={drawerOpen} {isActive} onNavigate={navTo} onClose={closeOverlays} />

<button
  type="button"
  class="of-ui-backdrop"
  class:is-open={searchOpen || drawerOpen}
  aria-label="Close overlay"
  tabindex={searchOpen || drawerOpen ? 0 : -1}
  onclick={closeOverlays}
></button>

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
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    padding: 0 clamp(16px, 3.2vw, 48px);
  }

  .of-topbar__side {
    display: flex;
    align-items: center;
    min-width: 0;
  }

  .of-topbar__side--left { justify-content: flex-start; gap: 8px; }
  .of-topbar__side--right { justify-content: flex-end; gap: 14px; }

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

  .of-icon-button:hover,
  .of-icon-button:focus-visible { color: #ffffff; }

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

  .of-window-controls {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-left: 6px;
    padding-left: 10px;
    border-left: 1px solid rgba(255, 255, 255, 0.14);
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

  .of-window-btn:hover,
  .of-window-btn:focus-visible {
    background: rgba(255, 255, 255, 0.12);
    color: #ffffff;
  }

  .of-window-btn--close:hover,
  .of-window-btn--close:focus-visible {
    background: rgba(239, 68, 68, 0.85);
    color: #ffffff;
  }

  @media (max-width: 720px), (pointer: coarse) {
    .of-window-controls { display: none; }
  }

  @media (max-width: 720px) {
    .desktop-only { display: none; }
    .of-topbar { padding: 0 12px; gap: 8px; }
    .of-topbar__side--right { gap: 4px; }
    .of-icon-button { width: 44px; height: 44px; }
  }
</style>
