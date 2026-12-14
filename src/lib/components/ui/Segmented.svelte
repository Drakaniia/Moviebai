<script lang="ts">
  let {
    options,
    value = $bindable(),
    label,
  }: { options: { label: string; value: string }[]; value: string; label: string } = $props();

  function onkey(event: KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const i = options.findIndex((o) => o.value === value);
    value = options[(i + step + options.length) % options.length].value;
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="seg" role="radiogroup" aria-label={label} onkeydown={onkey}>
  {#each options as option (option.value)}
    <button
      type="button"
      role="radio"
      aria-checked={value === option.value}
      tabindex={value === option.value ? 0 : -1}
      onclick={() => (value = option.value)}
    >{option.label}</button>
  {/each}
</div>

<style>
  .seg {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-md);
    background: var(--fill);
  }
  button {
    min-height: 32px;
    padding: 0 0.95rem;
    border: 0;
    border-radius: calc(var(--radius-md) - 2px);
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.85rem;
    font-weight: 600;
    transition: background-color 150ms ease-out, color 150ms ease-out;
  }
  button[aria-checked="true"] {
    background: rgba(255, 255, 255, 0.92);
    color: #0b0f1a;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  }
  button:active { transform: scale(0.97); }
  @media (pointer: coarse) { button { min-height: 40px; } }
</style>
