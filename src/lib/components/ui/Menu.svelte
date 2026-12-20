<script lang="ts" module>
  export type MenuItem = { label: string; value: string; danger?: boolean; disabled?: boolean; hint?: string };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    items,
    selected,
    onselect,
    label,
    align = "start",
    variant = "secondary",
    size = "",
    disabled = false,
    children,
  }: {
    items: MenuItem[];
    selected?: string;
    onselect: (value: string) => void;
    label: string;
    align?: "start" | "end";
    variant?: "primary" | "secondary" | "ghost";
    size?: "" | "sm" | "lg";
    disabled?: boolean;
    children: Snippet;
  } = $props();

  const uid = $props.id();
  let open = $state(false);
  let root: HTMLDivElement;
  let list = $state<HTMLDivElement>();

  const enabled = () => [...(list?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [])];

  function close(restore = true) {
    open = false;
    if (restore) root.querySelector<HTMLElement>("button")?.focus();
  }

  function pick(item: MenuItem) {
    if (item.disabled) return;
    onselect(item.value);
    close();
  }

  function onkey(event: KeyboardEvent) {
    const els = enabled();
    const at = els.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => { event.preventDefault(); els[(i + els.length) % els.length]?.focus(); };
    if (event.key === "Escape") { event.preventDefault(); close(); }
    else if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at < 0 ? -1 : at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(-1);
    else if (event.key === "Tab") close(false);
  }

  async function toggle() {
    open = !open;
    if (!open) return;
    await Promise.resolve();
    queueMicrotask(() => (enabled().find((el) => el.getAttribute("aria-checked") === "true") ?? enabled()[0])?.focus());
  }
</script>

<svelte:window onpointerdown={(e) => open && !root.contains(e.target as Node) && close(false)} />

<div class="menu" bind:this={root}>
  <button
    type="button"
    class="btn btn-{variant} {size && `btn-${size}`}"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls="{uid}-list"
    aria-label={label}
    {disabled}
    onclick={toggle}
  >
    {@render children()}
    <svg viewBox="0 0 12 12" aria-hidden="true" class="chev"><path d="m2.5 4.5 3.5 3.5 3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
  </button>
  {#if open}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div id="{uid}-list" class="list material {align}" role="menu" aria-label={label} bind:this={list} onkeydown={onkey}>
      {#each items as item (item.value)}
        <button
          type="button"
          role={selected === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={selected === undefined ? undefined : selected === item.value}
          aria-disabled={item.disabled || undefined}
          class="item"
          class:danger={item.danger}
          tabindex="-1"
          onclick={() => pick(item)}
        >
          <span class="check" aria-hidden="true">{selected === item.value ? "✓" : ""}</span>
          <span class="text">{item.label}</span>
          {#if item.hint}<small>{item.hint}</small>{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .menu { position: relative; display: inline-block; }
  .chev { width: 0.7em; height: 0.7em; opacity: 0.7; transition: transform 150ms var(--ease-out); }
  [aria-expanded="true"] .chev { transform: rotate(180deg); }

  .list {
    position: absolute;
    top: calc(100% + 6px);
    z-index: 60;
    min-width: max(100%, 12rem);
    max-height: 55dvh;
    overflow-y: auto;
    padding: 6px;
    border-radius: var(--radius-lg);
    transform-origin: top left;
    animation: pop 170ms var(--ease-out);
  }
  .list.start { left: 0; }
  .list.end { right: 0; transform-origin: top right; }

  .item {
    display: grid;
    grid-template-columns: 1.1rem 1fr auto;
    align-items: center;
    gap: 0.35rem;
    width: 100%;
    min-height: 36px;
    padding: 0 0.6rem 0 0.4rem;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 0.88rem;
    text-align: left;
  }
  .item small { color: var(--text-muted); }
  .check { font-size: 0.8rem; color: var(--accent-hover); }
  .item.danger { color: var(--danger); }
  .item:focus-visible { outline: 0; background: var(--accent); color: #fff; }
  .item[aria-disabled="true"] { opacity: 0.4; }
  @media (hover: hover) and (pointer: fine) {
    .item:hover:not([aria-disabled="true"]) { background: var(--fill); }
  }

  /* Phones: open centered so a list anchored near a screen edge can't spill off it. */
  @media (max-width: 640px) {
    .list.start, .list.end {
      position: fixed;
      inset: 0;
      z-index: 80;
      width: min(20rem, calc(100vw - 2rem));
      min-width: 0;
      height: fit-content;
      max-height: 70dvh;
      margin: auto;
      overflow-y: auto;
      overscroll-behavior: contain;
      transform-origin: center;
    }
  }

  @keyframes pop {
    from { opacity: 0; transform: scale(0.95); }
  }
  @media (prefers-reduced-motion: reduce) {
    .list { animation: none; }
  }
</style>
