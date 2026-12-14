<script lang="ts">
  let { checked = $bindable(false), label, disabled = false, bare = false, onchange }: { checked?: boolean; label: string; disabled?: boolean; bare?: boolean; onchange?: () => void } = $props();
</script>

<label class="toggle" class:disabled>
  <span class:sr-only={bare}>{label}</span>
  <input type="checkbox" role="switch" bind:checked {disabled} {onchange} />
  <i aria-hidden="true"></i>
</label>

<style>
  .toggle { display: inline-flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 44px; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .disabled { opacity: 0.4; }
  input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  i {
    position: relative;
    flex-shrink: 0;
    width: 51px;
    height: 31px;
    border-radius: 999px;
    background: var(--fill-hover);
    transition: background-color 200ms ease-out;
  }
  i::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 27px;
    height: 27px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.4);
    transition: transform 220ms var(--ease-out), width 120ms ease-out;
  }
  input:checked + i { background: var(--hd-green); }
  input:checked + i::after { transform: translateX(20px); }
  .toggle:active i::after { width: 31px; }
  input:checked:active + i::after { transform: translateX(16px); }
  input:focus-visible + i { outline: 2px solid var(--cyan); outline-offset: 2px; }
</style>
