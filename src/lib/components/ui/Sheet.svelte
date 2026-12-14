<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    open = $bindable(false),
    title,
    children,
  }: { open?: boolean; title: string; children: Snippet } = $props();

  let dialog: HTMLDialogElement;

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  class="sheet material"
  aria-label={title}
  onclose={() => (open = false)}
  onclick={(e) => e.target === dialog && (open = false)}
>
  <h2>{title}</h2>
  <div class="body">{@render children()}</div>
</dialog>

<style>
  .sheet {
    width: min(26rem, calc(100vw - 2rem));
    padding: 1.4rem;
    border-radius: 22px;
    color: var(--text);
    transition: opacity 200ms ease-out, transform 260ms var(--ease-out), overlay 260ms allow-discrete, display 260ms allow-discrete;
    opacity: 0;
    transform: scale(0.96);
  }
  .sheet[open] { opacity: 1; transform: none; }
  @starting-style { .sheet[open] { opacity: 0; transform: scale(0.96); } }
  .sheet::backdrop {
    background: rgba(0, 0, 0, 0.5);
    transition: opacity 200ms ease-out, overlay 200ms allow-discrete, display 200ms allow-discrete;
    opacity: 0;
  }
  .sheet[open]::backdrop { opacity: 1; }
  @starting-style { .sheet[open]::backdrop { opacity: 0; } }
  h2 { margin: 0 0 0.6rem; font-size: 1.15rem; }
  .body { display: grid; gap: 0.9rem; color: var(--text-secondary); }
  @media (max-width: 720px) {
    .sheet { margin: auto auto 0.75rem; }
  }
  @media (prefers-reduced-motion: reduce) { .sheet { transform: none; } }
</style>
