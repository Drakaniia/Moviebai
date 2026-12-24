<script lang="ts">
  import { isTauriRuntime } from "#lib/proxy";
  import { appStore } from "#lib/state.svelte";

  let {
    open,
    isActive,
    onNavigate,
    onClose,
  }: {
    open: boolean;
    isActive: (path: string) => boolean;
    onNavigate: (path: string) => void;
    onClose: () => void;
  } = $props();

  let drawerTouchStartY = 0;

  function onDrawerTouchStart(event: TouchEvent) {
    drawerTouchStartY = event.touches[0]?.clientY ?? 0;
  }

  function onDrawerTouchEnd(event: TouchEvent) {
    const endY = event.changedTouches[0]?.clientY ?? drawerTouchStartY;
    if (open && endY - drawerTouchStartY < -40) {
      onClose();
    }
  }
</script>

<aside
  id="of-drawer"
  class="of-drawer"
  class:is-open={open}
  data-focus-trap={open || undefined}
  aria-hidden={!open}
  ontouchstart={onDrawerTouchStart}
  ontouchend={onDrawerTouchEnd}
>
  <div class="of-drawer__head">
    <button type="button" class="of-drawer__close" aria-label="Close menu" onclick={onClose}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  </div>

  <nav class="of-drawer__nav" aria-label="Main Menu">
    <button type="button" class="drawer-link" class:is-active={isActive("/")} onclick={() => onNavigate("/")}>
      <span class="drawer-dot"></span>
      <span>HOME</span>
      <span class="drawer-chev">›</span>
    </button>
    <button type="button" class="drawer-link" onclick={() => onNavigate("/search?type=movie")}>
      <span class="drawer-dot"></span>
      <span>MOVIES</span>
      <span class="drawer-chev">›</span>
    </button>
    <button type="button" class="drawer-link" onclick={() => onNavigate("/search?type=tv")}>
      <span class="drawer-dot"></span>
      <span>TV SHOWS</span>
      <span class="drawer-chev">›</span>
    </button>
    <button type="button" class="drawer-link" class:is-active={isActive("/upcoming")} onclick={() => onNavigate("/upcoming")}>
      <span class="drawer-dot"></span>
      <span>UPCOMING</span>
      <span class="drawer-chev">›</span>
    </button>
    <button type="button" class="drawer-link" class:is-active={isActive("/search")} onclick={() => onNavigate("/search")}>
      <span class="drawer-dot"></span>
      <span>EXPLORE &amp; GENRES</span>
      <span class="drawer-chev">›</span>
    </button>
    <button type="button" class="drawer-link" class:is-active={isActive("/watchlist")} onclick={() => onNavigate("/watchlist")}>
      <span class="drawer-dot"></span>
      <span>MY LIST {#if appStore.watchlist.length > 0}({appStore.watchlist.length}){/if}</span>
      <span class="drawer-chev">›</span>
    </button>
    {#if isTauriRuntime() && !appStore.tvMode}
      <button type="button" class="drawer-link" class:is-active={isActive("/downloads")} onclick={() => onNavigate("/downloads")}>
        <span class="drawer-dot"></span>
        <span>DOWNLOADS</span>
        <span class="drawer-chev">›</span>
      </button>
    {/if}
    <button type="button" class="drawer-link" class:is-active={isActive("/profile")} onclick={() => onNavigate("/profile")}>
      <span class="drawer-dot"></span>
      <span>PROFILE &amp; SETTINGS</span>
      <span class="drawer-chev">›</span>
    </button>
  </nav>
</aside>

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

  .of-drawer__close:hover { color: var(--text); }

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
  .drawer-link.is-active .drawer-dot { background: var(--cyan); }

  .drawer-chev {
    margin-left: auto;
    font-size: 1.1rem;
    opacity: 0.75;
  }

  .mobile-tabs { display: none; }

  @media (max-width: 720px) {
    .of-drawer {
      right: 0;
      width: 100%;
      height: auto;
      max-height: calc(100dvh - var(--mobile-tab-height) - env(safe-area-inset-bottom, 0px));
      padding-bottom: 12px;
      border-bottom: 1px solid var(--border-strong);
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55);
      transform: translateY(-108%);
    }

    .of-drawer.is-open { transform: translateY(0); }

    .of-drawer__head {
      min-height: var(--nav-height);
      padding: 0 12px;
    }

    .of-drawer__nav {
      padding: 4px 20px 16px;
      gap: 2px;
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

    .mobile-tabs a.active { color: var(--text); }
  }
</style>
