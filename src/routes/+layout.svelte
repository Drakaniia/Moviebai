<script lang="ts">
  import "../app.css";
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import Navbar from "#lib/components/Navbar.svelte";
  import TvRail from "#lib/components/TvRail.svelte";
  import Toaster from "#lib/components/ui/Toaster.svelte";
  import { toasts } from "#lib/components/ui/toast.svelte";
  import { checkForUpdate, type UpdateInfo } from "#lib/updater";
  import { dueReminders } from "#lib/upcoming";
  import { initImageCache } from "#lib/image-cache.svelte";
  import { isTauriRuntime } from "#lib/proxy";
  import { appStore } from "#lib/state.svelte";
  import { installSpatialNav } from "#lib/tv";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { getCurrentWindow } from "@tauri-apps/api/window";

  let { children } = $props();
  let showScrollTop = $state(false);
  let updateInfo = $state<UpdateInfo | null>(null);
  let updating = $state(false);
  let updateError = $state<string | null>(null);

  const isHome = $derived(page.url.pathname === "/");

  onMount(() => {
    const due = dueReminders(appStore.reminders);
    if (due.length === 1) toasts.show(`Releases soon: ${due[0].title}`, "info", 5000);
    else if (due.length > 1) toasts.show(`${due.length} reminded titles release soon`, "info", 5000);
    checkForUpdate()
      .then((info) => {
        updateInfo = info;
      })
      .catch(() => {});
  });

  async function handleUpdate() {
    if (!updateInfo || updating) return;
    updating = true;
    updateError = null;
    try {
      await updateInfo.install();
    } catch (err) {
      updateError = err instanceof Error ? err.message : "Update failed";
      updating = false;
    }
  }

  $effect(() => {
    const tvMode = appStore.tvMode;
    document.documentElement.classList.toggle("tv-mode", tvMode);
    if (tvMode) initImageCache();
    // Desktop HTPC: go fullscreen and scale up for couch distance. Android TV already scales by density.
    if (isTauriRuntime() && !/android|iphone|ipad|ipod/i.test(navigator.userAgent)) {
      getCurrentWindow().setFullscreen(tvMode).catch(() => {});
      getCurrentWebview().setZoom(tvMode ? 1.25 : 1).catch(() => {});
    }
    return tvMode ? installSpatialNav() : undefined;
  });

  $effect(() => {
    const onScroll = () => {
      showScrollTop = window.scrollY > 420;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  });
</script>

{#if appStore.tvMode}
  <TvRail />
{:else}
  <Navbar />
{/if}

<main class="app-shell" class:is-home={isHome}>
  {@render children()}
</main>

<footer class="footer-custom footer-custom--minimal">
  <div class="footer-minimal">
    <a href="/" class="footer-brand">MOVIEBAI</a>
    <p class="footer-note">TMDB metadata &amp; custom media sources</p>
  </div>
</footer>

<button
  type="button"
  class="of-scroll-top"
  class:is-visible={showScrollTop}
  aria-label="Scroll to top"
  onclick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
>
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <path d="m18 15-6-6-6 6" />
  </svg>
</button>

{#if updateInfo}
  <div class="update-toast material" role="status" aria-live="polite">
    <div class="update-toast__text">
      <strong>Update v{updateInfo.version}</strong>
      {#if updateError}
        <span class="update-toast__err">{updateError}</span>
      {:else}
        <span>
          {updateInfo.kind === "android"
            ? "New APK ready"
            : updateInfo.kind === "release"
              ? "New release available"
              : "Ready to install"}
        </span>
      {/if}
    </div>
    <div class="update-toast__actions">
      <button type="button" class="btn btn-primary btn-sm" onclick={handleUpdate} disabled={updating}>
        {updating ? "Updating..." : updateInfo.kind === "desktop" ? "Update & Restart" : "Download"}
      </button>
      <button
        type="button"
        class="btn btn-ghost btn-sm btn-icon"
        aria-label="Dismiss update"
        onclick={() => (updateInfo = null)}
      >
        ✕
      </button>
    </div>
  </div>
{/if}

<Toaster />

<style>
  .footer-custom--minimal {
    border-top: 1px solid rgba(148, 163, 184, 0.08);
    padding: 2.2rem 1rem 2.6rem;
    margin-top: 2.5rem;
  }

  .footer-minimal {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    text-align: center;
  }

  .footer-brand {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 1.25rem;
    font-weight: 500;
    letter-spacing: 0.24em;
    text-transform: uppercase;
    color: var(--text);
    opacity: 0.92;
  }

  .footer-note {
    margin: 0;
    font-size: 0.76rem;
    color: var(--text-muted);
    letter-spacing: 0.02em;
  }

  .of-scroll-top {
    position: fixed;
    right: 18px;
    bottom: 18px;
    z-index: 35;
    width: 38px;
    height: 38px;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
    background: var(--bg-elevated);
    color: var(--text);
    display: grid;
    place-items: center;
    opacity: 0;
    visibility: hidden;
    transform: translateY(8px);
    transition:
      opacity 220ms ease,
      transform 220ms ease,
      visibility 220ms linear,
      border-color 180ms ease;
  }

  .of-scroll-top.is-visible {
    opacity: 1;
    visibility: visible;
    transform: translateY(0);
  }

  .of-scroll-top:hover {
    border-color: var(--cyan);
  }

  @media (max-width: 720px) {
    .of-scroll-top {
      width: 44px;
      height: 44px;
      bottom: calc(var(--mobile-tab-height) + 14px);
    }
    .update-toast {
      left: 12px;
      right: 12px;
      bottom: calc(var(--mobile-tab-height) + 14px);
    }
  }

  .update-toast {
    position: fixed;
    left: 18px;
    bottom: 18px;
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    border-radius: 12px;
    border: 1px solid var(--border-strong);
    background: var(--bg-elevated);
    color: var(--text);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
    font-size: 0.85rem;
  }

  .update-toast__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .update-toast__text span {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .update-toast__err {
    color: #f87171 !important;
  }

  .update-toast__actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }

</style>
