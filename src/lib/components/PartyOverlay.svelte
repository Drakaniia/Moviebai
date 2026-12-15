<script lang="ts">
  import { watchParty } from "#lib/watch-party.svelte";
  import { CHAT_MAX, REACTIONS } from "#lib/watch-party-msg";

  let root = $state<HTMLDivElement>();
  let fullscreen = $state(false);
  let typing = $state(false);
  let draft = $state("");

  const recent = $derived(watchParty.chat.slice(-5));

  $effect(() => {
    const update = () => (fullscreen = Boolean(root && document.fullscreenElement?.contains(root)));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  });

  // Fullscreen the whole stage, not the <video>, so chat and reactions stay visible.
  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void root?.parentElement?.requestFullscreen().catch(() => {});
  }

  function send(e: SubmitEvent) {
    e.preventDefault();
    watchParty.say(draft);
    draft = "";
  }
</script>

<div class="overlay" bind:this={root}>
  <div class="floats" aria-hidden="true">
    {#each watchParty.reactions as r (r.id)}
      <span class="float" style:left="{r.x}%">{r.emoji}</span>
    {/each}
  </div>

  <button
    type="button"
    class="fs-btn"
    aria-label={fullscreen ? "Exit party fullscreen" : "Party fullscreen with chat"}
    onclick={toggleFullscreen}
  >{fullscreen ? "⤡" : "⤢"}</button>

  {#if fullscreen}
    <div class="fs-chat">
      <ol aria-live="polite">
        {#each recent as line (line.id)}
          <li class:system={line.kind === "system"}>
            {#if line.kind === "chat"}<strong>{line.mine ? "You" : line.name}</strong>{/if}
            {line.text}
          </li>
        {/each}
      </ol>
      {#if typing}
        <form onsubmit={send}>
          <!-- svelte-ignore a11y_autofocus -->
          <input bind:value={draft} maxlength={CHAT_MAX} placeholder="Say something…" aria-label="Chat message" autofocus />
          <button type="submit" disabled={!draft.trim()}>Send</button>
        </form>
      {/if}
      <div class="fs-actions">
        <button type="button" aria-pressed={typing} aria-label="Type a message" onclick={() => (typing = !typing)}>💬</button>
        {#each REACTIONS as emoji (emoji)}
          <button type="button" aria-label="React {emoji}" onclick={() => watchParty.react(emoji)}>{emoji}</button>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .overlay {
    position: absolute;
    inset: 0;
    z-index: 3;
    pointer-events: none;
  }

  .floats {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  .float {
    position: absolute;
    bottom: 18%;
    font-size: 2rem;
    animation: rise 2.6s var(--ease-out) forwards;
  }

  @keyframes rise {
    0% { transform: translateY(0) scale(0.6); opacity: 0; }
    12% { transform: translateY(-12%) scale(1.1); opacity: 1; }
    100% { transform: translateY(-260%) scale(1); opacity: 0; }
  }

  @media (prefers-reduced-motion: reduce) {
    .float { animation: fade 2.6s linear forwards; }
    @keyframes fade { 0%, 70% { opacity: 1; } 100% { opacity: 0; } }
  }

  button {
    pointer-events: auto;
    font: inherit;
    cursor: pointer;
  }

  .fs-btn {
    position: absolute;
    top: 0.6rem;
    right: 0.6rem;
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    font-size: 1.1rem;
  }

  .fs-chat {
    position: absolute;
    left: 1rem;
    bottom: 4.5rem;
    width: min(360px, 60%);
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    mask-image: linear-gradient(180deg, transparent, #000 35%);
  }

  li {
    width: fit-content;
    max-width: 100%;
    padding: 0.3rem 0.6rem;
    border-radius: var(--radius-sm);
    background: rgba(0, 0, 0, 0.5);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
    text-shadow: 0 1px 2px #000;
  }

  li strong {
    margin-right: 0.35rem;
    color: var(--cyan);
  }

  li.system {
    color: var(--text-muted);
    font-style: italic;
  }

  form {
    display: flex;
    gap: 0.35rem;
    pointer-events: auto;
  }

  form input {
    flex: 1;
    min-width: 0;
  }

  form button,
  .fs-actions button {
    border: 0;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    padding: 0.35rem 0.7rem;
  }

  .fs-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .fs-actions button[aria-pressed="true"] {
    background: var(--accent);
  }
</style>
