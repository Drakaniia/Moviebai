<script lang="ts">
  import Segmented from "./ui/Segmented.svelte";
  import Toggle from "./ui/Toggle.svelte";
  import { isAndroidTv } from "#lib/tv";
  import { watchParty } from "#lib/watch-party.svelte";
  import { CHAT_MAX, EMOJIS, NAME_MAX, REACTIONS, nameHue } from "#lib/watch-party-msg";

  let tab = $state("chat");
  let draft = $state("");
  let picker = $state(false);
  let nameDraft = $state(watchParty.name);
  let log = $state<HTMLOListElement>();
  let input = $state<HTMLInputElement>();

  const isHost = $derived(watchParty.role === "host");

  $effect(() => {
    void watchParty.chat.length;
    log?.scrollTo({ top: log.scrollHeight });
  });

  function send(e: SubmitEvent) {
    e.preventDefault();
    watchParty.say(draft);
    draft = "";
    picker = false;
  }

  function insert(emoji: string) {
    draft = (draft + emoji).slice(0, CHAT_MAX);
    input?.focus();
  }

  function rename(e: SubmitEvent) {
    e.preventDefault();
    watchParty.setName(nameDraft);
    nameDraft = watchParty.name;
  }

  const initial = (name: string) => [...name][0]?.toUpperCase() ?? "?";
</script>

<section class="party-panel" aria-label="Watch party">
  <Segmented
    label="Party panel"
    bind:value={tab}
    options={[
      { label: "Chat", value: "chat" },
      { label: `Members (${watchParty.members.length})`, value: "members" },
    ]}
  />

  {#if tab === "chat"}
    <ol class="log" bind:this={log} aria-live="polite">
      {#each watchParty.chat as line (line.id)}
        {#if line.kind === "system"}
          <li class="system">{line.text}</li>
        {:else}
          <li class="msg" class:mine={line.mine}>
            <span class="avatar" style:--h={nameHue(line.name)} aria-hidden="true">{initial(line.name)}</span>
            <div class="bubble">
              <strong>{line.mine ? "You" : line.name}</strong>
              <p>{line.text}</p>
            </div>
          </li>
        {/if}
      {:else}
        <li class="system">
          {watchParty.members.length ? "No messages yet. Say hi 👋" : "Connecting to the room…"}
        </li>
      {/each}
    </ol>

    <div class="reactions" role="group" aria-label="Send a reaction">
      {#each REACTIONS as emoji (emoji)}
        <button type="button" aria-label="React {emoji}" onclick={() => watchParty.react(emoji)}>{emoji}</button>
      {/each}
    </div>

    {#if picker}
      <div class="picker" role="group" aria-label="Insert emoji">
        {#each EMOJIS as emoji (emoji)}
          <button type="button" aria-label="Insert {emoji}" onclick={() => insert(emoji)}>{emoji}</button>
        {/each}
      </div>
    {/if}

    <!-- Typing with a TV remote is painful; reactions above still work. -->
    {#if !isAndroidTv()}
      <form class="composer" onsubmit={send}>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label="Emoji"
          aria-expanded={picker}
          onclick={() => (picker = !picker)}
        >😊</button>
        <input bind:this={input} bind:value={draft} maxlength={CHAT_MAX} placeholder="Say something…" aria-label="Chat message" />
        <button type="submit" class="btn btn-primary" disabled={!draft.trim()}>Send</button>
      </form>
    {/if}
  {:else}
    <form class="name-form" onsubmit={rename}>
      <label for="party-name">Your name</label>
      <div>
        <input id="party-name" bind:value={nameDraft} maxlength={NAME_MAX} autocomplete="nickname" />
        <button type="submit" class="btn btn-secondary" disabled={!nameDraft.trim() || nameDraft.trim() === watchParty.name}>
          Save
        </button>
      </div>
    </form>

    {#if isHost}
      <Toggle
        label="Only I control playback"
        checked={watchParty.locked}
        onchange={() => watchParty.setLocked(!watchParty.locked)}
      />
    {:else if watchParty.locked}
      <p class="note">The host controls playback.</p>
    {/if}

    <ul class="members">
      {#each watchParty.members as m (m.id)}
        <li>
          <span class="avatar" style:--h={nameHue(m.name)} aria-hidden="true">{initial(m.name)}</span>
          <span class="name">{m.name}</span>
          {#if m.id === watchParty.hostId}<span class="badge host">Host</span>{/if}
          {#if m.id === watchParty.myId}<span class="badge">You</span>{/if}
          {#if isHost && m.id !== watchParty.myId}
            <button type="button" class="btn btn-ghost btn-sm kick" onclick={() => watchParty.kick(m.id)}>Remove</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .party-panel {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    height: 100%;
    min-height: 0;
  }

  .log,
  .members {
    list-style: none;
    margin: 0;
    padding: 0.25rem 0;
    flex: 1;
    min-height: 12rem;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .system {
    align-self: center;
    color: var(--text-muted);
    font-size: 0.8rem;
    text-align: center;
  }

  .msg {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
  }

  .msg.mine {
    flex-direction: row-reverse;
  }

  .avatar {
    flex: none;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: hsl(var(--h) 55% 42%);
    color: #fff;
    font-size: 0.8rem;
    font-weight: 700;
  }

  .bubble {
    max-width: 80%;
    padding: 0.4rem 0.65rem;
    border-radius: var(--radius-md);
    background: var(--fill);
  }

  .mine .bubble {
    background: var(--accent);
  }

  .bubble strong {
    display: block;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .bubble p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .reactions,
  .picker {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .reactions button,
  .picker button {
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--fill);
    font-size: 1.15rem;
    min-width: 36px;
    min-height: 36px;
    cursor: pointer;
  }

  .reactions button:hover,
  .picker button:hover {
    background: var(--fill-hover);
  }

  .reactions button:active {
    transform: scale(0.9);
  }

  .picker {
    padding: 0.4rem;
    border-radius: var(--radius-md);
    background: var(--bg-surface);
  }

  .composer,
  .name-form div {
    display: flex;
    gap: 0.4rem;
  }

  .composer input,
  .name-form input {
    flex: 1;
    min-width: 0;
  }

  .name-form {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .name-form label,
  .note {
    color: var(--text-muted);
    font-size: 0.8rem;
    margin: 0;
  }

  .members li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .badge {
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    background: var(--fill);
    color: var(--text-muted);
    font-size: 0.7rem;
  }

  .badge.host {
    background: rgba(234, 179, 8, 0.18);
    color: var(--gold);
  }

  .kick {
    margin-left: auto;
    color: var(--danger);
  }
</style>
