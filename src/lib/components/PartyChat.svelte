<script lang="ts">
  import { watchParty } from "$lib/watch-party.svelte";
  import { CHAT_MAX } from "$lib/watch-party-msg";

  let draft = $state("");
  let log: HTMLOListElement | undefined = $state();

  $effect(() => {
    void watchParty.chat.length;
    log?.scrollTo({ top: log.scrollHeight });
  });

  function send(e: SubmitEvent) {
    e.preventDefault();
    watchParty.say(draft);
    draft = "";
  }
</script>

<section class="party-chat" aria-label="Watch party chat">
  <ol bind:this={log} aria-live="polite">
    {#each watchParty.chat as m, i (i)}
      <li class:mine={m.mine}><strong>{m.mine ? "You" : "Peer"}:</strong> {m.text}</li>
    {/each}
  </ol>
  <form onsubmit={send}>
    <input bind:value={draft} maxlength={CHAT_MAX} placeholder="Say something…" aria-label="Chat message" />
    <button type="submit" class="btn btn-secondary" disabled={!draft.trim()}>Send</button>
  </form>
</section>

<style>
  .party-chat {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  ol {
    list-style: none;
    margin: 0;
    padding: 0.5rem;
    max-height: 10rem;
    overflow-y: auto;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
  }

  li {
    overflow-wrap: anywhere;
  }

  li.mine strong {
    color: var(--accent, inherit);
  }

  form {
    display: flex;
    gap: 0.4rem;
  }

  input {
    flex: 1;
  }
</style>
