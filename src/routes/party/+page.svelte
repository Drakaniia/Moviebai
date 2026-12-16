<script lang="ts">
  import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { onDestroy, untrack } from "svelte";
  import PartyPanel from "#lib/components/PartyPanel.svelte";
  import WatchView from "#lib/components/WatchView.svelte";
  import Sheet from "#lib/components/ui/Sheet.svelte";
  import { toasts } from "#lib/components/ui/toast.svelte";
  import { isTauriRuntime } from "#lib/proxy";
  import { watchParty } from "#lib/watch-party.svelte";

  const room = $derived((page.url.searchParams.get("room") ?? "").toUpperCase());
  const hasTitle = $derived(page.url.searchParams.has("id"));
  const isHost = $derived(watchParty.role === "host");
  let chatOpen = $state(false);
  let leaveOpen = $state(false);
  let leaveHref = "/";
  let leaving = false;
  // Page the room was opened from ("" for a fresh load); set once, later navigations stay in the room.
  let openedFrom: string | undefined;
  afterNavigate(({ from }) => {
    openedFrom ??= from ? from.url.pathname + from.url.search : "";
  });

  // Opened from an invite (or refreshed): join unless already in this room.
  $effect(() => {
    const code = room;
    if (code && untrack(() => watchParty.code) !== code) watchParty.join(code);
  });

  // Guests follow the host to whatever title/episode it is playing.
  $effect(() => {
    const href = watchParty.redirect;
    if (!href) return;
    watchParty.redirect = null;
    goto(href, { replaceState: true }).catch(() => (watchParty.error = "Could not open the host's title."));
  });

  // The room lives only on this page.
  onDestroy(() => watchParty.leave());

  beforeNavigate((nav) => {
    if (leaving || !watchParty.role) return;
    // Tab close/reload: only the browser's own prompt is possible.
    if (nav.type === "leave") {
      if (isHost && watchParty.members.length > 1) nav.cancel();
      return;
    }
    const to = nav.to?.url;
    if (!to || to.pathname === "/party") return;
    nav.cancel();
    // Host clicking another title: keep the room and take everyone along. Back/forward still asks.
    if (isHost && nav.type === "link" && to.pathname === "/watch" && to.searchParams.has("id")) {
      const next = new URL(to.href);
      next.pathname = "/party";
      next.searchParams.set("room", room);
      void goto(next.pathname + next.search, { replaceState: true });
      return;
    }
    askLeave(to.pathname + to.search + to.hash);
  });

  function askLeave(href: string) {
    leaveHref = href;
    leaveOpen = true;
  }

  function leaveTo(href: string) {
    leaveOpen = false;
    leaving = true;
    // Never leave the room's history entry behind: Back would land in it and rejoin (#24).
    if (href === openedFrom) history.back();
    else void goto(href, { replaceState: true });
  }

  async function copyInvite() {
    // Desktop/mobile app URLs are not shareable, so the app copies the code.
    const text = isTauriRuntime() ? room : `${location.origin}/party?room=${room}`;
    try {
      await navigator.clipboard.writeText(text);
      toasts.show(isTauriRuntime() ? `Room code ${room} copied` : "Invite link copied");
    } catch {
      toasts.show("Could not copy. Share the code instead.", "error");
    }
  }

  function hostNew() {
    watchParty.host();
    const url = new URL(page.url.href);
    url.searchParams.set("room", watchParty.code);
    void goto(url.pathname + url.search, { replaceState: true });
  }

  function exit() {
    const url = new URL(page.url.href);
    url.pathname = "/watch";
    url.searchParams.delete("room");
    const href = hasTitle ? url.pathname + url.search : "/";
    if (isHost && watchParty.members.length > 1) askLeave(href);
    else leaveTo(href);
  }
</script>

<svelte:head><title>Watch party {room} · Moviebai</title></svelte:head>

<div class="room">
  <header class="room-bar">
    <div class="room-info">
      <span class="live" class:on={Boolean(watchParty.role)} aria-hidden="true"></span>
      <span>Room <strong class="code">{room || "—"}</strong></span>
      {#if watchParty.role}
        <span class="muted">· {watchParty.members.length} watching</span>
        {#if watchParty.locked}<span class="muted">· Host controls playback</span>{/if}
      {/if}
    </div>
    <div class="room-actions">
      {#if watchParty.role}
        <button type="button" class="btn btn-secondary btn-sm" onclick={copyInvite}>
          {isTauriRuntime() ? "Copy code" : "Copy invite"}
        </button>
      {/if}
      <button type="button" class="btn btn-secondary btn-sm" onclick={exit}>{isHost ? "End room" : "Leave"}</button>
    </div>
  </header>

  <div class="room-grid">
    <div class="room-main">
      {#if hasTitle}
        <WatchView />
      {:else}
        <div class="waiting">
          <div class="spinner" aria-hidden="true"></div>
          <p role="status">{watchParty.role ? "Waiting for the host's video…" : "Not connected."}</p>
        </div>
      {/if}
    </div>

    <aside class="room-side material">
      {#if watchParty.role}
        <PartyPanel />
      {:else}
        {@render offline()}
      {/if}
    </aside>
  </div>
</div>

{#if watchParty.role}
  <button type="button" class="chat-fab btn btn-primary" onclick={() => (chatOpen = true)}>
    💬 Chat
    {#if watchParty.members.length > 1}<span class="count">{watchParty.members.length}</span>{/if}
  </button>
  <Sheet bind:open={chatOpen} title="Room {room}">
    <div class="sheet-panel"><PartyPanel /></div>
  </Sheet>
{/if}

<Sheet bind:open={leaveOpen} title={isHost ? "End the room?" : "Leave the room?"}>
  <p class="muted">
    {isHost ? "Leaving ends the watch party for everyone." : "You can rejoin later with the room code."}
  </p>
  <div class="leave-actions">
    <button type="button" class="btn btn-secondary" onclick={() => (leaveOpen = false)}>Stay</button>
    <button type="button" class="btn btn-primary" onclick={() => leaveTo(leaveHref)}>{isHost ? "End room" : "Leave"}</button>
  </div>
</Sheet>

{#snippet offline()}
  <div class="offline">
    <p>{watchParty.error || "You're not in this room."}</p>
    {#if room}
      <button type="button" class="btn btn-primary" onclick={() => watchParty.join(room)}>Rejoin</button>
    {/if}
    <button type="button" class="btn btn-secondary" onclick={hostNew}>Host a new room</button>
  </div>
{/snippet}

<style>
  .room {
    max-width: var(--max-width);
    margin: 0 auto;
  }

  .room-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 1rem var(--rail-pad) 0;
  }

  .room-info,
  .room-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .code {
    letter-spacing: 0.12em;
  }

  .muted {
    color: var(--text-muted);
  }

  .live {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--text-muted);
  }

  .live.on {
    background: var(--danger);
    box-shadow: 0 0 0 4px var(--danger-fill);
  }

  .room-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 360px;
    gap: 0.25rem;
    padding-right: var(--rail-pad);
  }

  .room-side {
    position: sticky;
    top: calc(var(--nav-height) + 1rem);
    height: calc(100dvh - var(--nav-height) - 2rem);
    margin-top: 1.25rem;
    padding: 0.85rem;
    border-radius: var(--radius-lg);
  }

  .waiting,
  .offline {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    text-align: center;
  }

  .waiting {
    min-height: 50vh;
    margin: 1.25rem var(--rail-pad);
    border-radius: var(--radius-lg);
    background: #040508;
    color: var(--text-muted);
  }

  .offline {
    height: 100%;
  }

  .spinner {
    width: 32px;
    height: 32px;
    border: 3px solid rgba(255, 255, 255, 0.22);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  .chat-fab {
    display: none;
  }

  .leave-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  .sheet-panel {
    height: 60dvh;
  }

  @media (max-width: 960px) {
    .room-grid {
      grid-template-columns: minmax(0, 1fr);
      padding-right: 0;
    }

    /* Panel moves into a sheet; keep the side slot only for the offline state. */
    .room-side:has(:global(.party-panel)) {
      display: none;
    }

    .room-side {
      position: static;
      height: auto;
      margin: 1rem var(--rail-pad);
    }

    .chat-fab {
      display: inline-flex;
      position: fixed;
      right: var(--rail-pad);
      bottom: calc(var(--mobile-tab-height) + 1rem + env(safe-area-inset-bottom));
      z-index: 20;
      gap: 0.4rem;
      box-shadow: var(--shadow-lg);
    }
  }

  .count {
    padding: 0 0.4rem;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.25);
    font-size: 0.8rem;
  }
</style>
