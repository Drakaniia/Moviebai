<script lang="ts">
  import { toasts } from "./toast.svelte";
</script>

<div class="toaster" aria-live="polite">
  {#each toasts.list as toast (toast.id)}
    <div class="toast material" class:error={toast.tone === "error"} role={toast.tone === "error" ? "alert" : "status"}>
      <span>{toast.message}</span>
      <button type="button" class="btn btn-ghost btn-sm btn-icon" aria-label="Dismiss" onclick={() => toasts.dismiss(toast.id)}>✕</button>
    </div>
  {/each}
</div>

<style>
  .toaster {
    position: fixed;
    z-index: 90;
    left: 50%;
    bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
    display: grid;
    gap: 0.5rem;
    width: min(26rem, calc(100vw - 2rem));
    transform: translateX(-50%);
    pointer-events: none;
  }
  .toast {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.55rem 0.6rem 0.55rem 1rem;
    border-radius: var(--radius-lg);
    font-size: 0.9rem;
    pointer-events: auto;
    transition: transform 400ms ease, opacity 400ms ease;
    @starting-style { opacity: 0; transform: translateY(100%); }
  }
  .toast.error { color: var(--danger); }
  @media (max-width: 720px) {
    .toaster { bottom: calc(var(--mobile-tab-height) + 1rem + env(safe-area-inset-bottom, 0px)); }
  }
</style>
