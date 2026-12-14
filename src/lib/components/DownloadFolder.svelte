<script lang="ts">
  import { downloads } from "#lib/downloads.svelte";

  // Android has no file manager to reveal a folder in.
  const canReveal = !/android/i.test(navigator.userAgent);
  let actionError = $state("");

  async function run(action: () => Promise<unknown>) {
    actionError = "";
    try {
      await action();
    } catch (error) {
      actionError = String(error);
    }
  }

  async function reveal(path: string) {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path);
  }
</script>

{#if downloads.folder}
  {@const folder = downloads.folder}
  <section class="folder" aria-label="Download folder">
    <div class="folder-path">
      <small>Saving to</small>
      <code>{folder.path}</code>
    </div>
    <div class="folder-actions">
      {#if canReveal}
        <button type="button" class="btn btn-secondary" onclick={() => run(() => reveal(folder.path))}>Open folder</button>
      {/if}
      <button type="button" class="btn btn-secondary" onclick={() => run(() => downloads.chooseFolder())}>Change folder</button>
      {#if folder.custom}
        <button type="button" class="btn btn-ghost" onclick={() => run(() => downloads.resetFolder())}>Use default</button>
      {/if}
    </div>
  </section>
  {#if actionError}
    <p class="folder-error" role="alert">{actionError}</p>
  {/if}
{/if}

<style>
  .folder {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    padding: 0.85rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
    overflow-wrap: anywhere;
  }

  .folder-path {
    display: grid;
    flex: 1 1 16rem;
    min-width: 0;
    gap: 0.2rem;
  }

  small {
    color: var(--text-secondary);
  }

  code {
    font-size: 0.85rem;
  }

  .folder-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .folder-error {
    margin: 0;
  }
</style>
