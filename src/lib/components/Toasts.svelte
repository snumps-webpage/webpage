<script lang="ts">
  import { toasts } from "$lib/toasts";
  import { flip } from "svelte/animate";
  import { fly } from "svelte/transition";
</script>

<div class="toast-container" aria-live="polite" aria-atomic="true">
  {#each toasts.items as toast (toast.id)}
    <div
      class="toast {toast.type}"
      role={toast.type === "error" ? "alert" : "status"}
      animate:flip={{ duration: 300 }}
      in:fly={{ y: 20, opacity: 0 }}
      out:fly={{ x: 20, opacity: 0 }}
    >
      <span class="message">{toast.message}</span>
      <button
        type="button"
        class="close"
        aria-label="알림 닫기"
        onclick={() => toasts.remove(toast.id)}>✕</button
      >
    </div>
  {/each}
</div>

<style>
  .toast-container {
    user-select: none;
    position: fixed;
    right: 20px;
    bottom: calc(20px + env(safe-area-inset-bottom, 0px));
    z-index: 10000;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: calc(100vw - 40px);
    pointer-events: none;
  }

  .toast {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 220px;
    max-width: 380px;
    padding: 6px 6px 6px 14px;
    border: 1px solid var(--rule);
    border-left: 2px solid var(--meta);
    background: var(--paper);
    pointer-events: auto;
  }

  .message {
    flex: 1;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1.5;
    color: var(--ink);
  }

  .close {
    flex: none;
    width: var(--touch);
    min-height: var(--touch);
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink-3);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    cursor: pointer;
  }

  .close:hover {
    color: var(--accent);
  }

  .toast.success {
    border-left-color: var(--success-ink);
  }
  .toast.error {
    border-color: var(--danger-rule);
    border-left-color: var(--danger-ink);
  }
  .toast.error .message {
    color: var(--danger-ink);
  }
</style>
