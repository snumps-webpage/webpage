<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Notice block: thin border with a 2px left rule in the tone colour, sans
   * text. `title` is a short bold lead. Use role="alert" / "status" only when
   * the notice appears in response to an action.
   */
  let {
    tone = "info",
    title = "",
    as = "div",
    class: klass = "",
    children,
    ...rest
  }: {
    tone?: "info" | "warn" | "error" | "success";
    title?: string;
    as?: string;
    class?: string;
    children: Snippet;
    [key: string]: unknown;
  } = $props();
</script>

<svelte:element this={as} class="p-notice p-notice--{tone} {klass}" {...rest}>
  {#if title}<strong class="p-notice__title">{title}</strong>{/if}
  {@render children()}
</svelte:element>

<style>
  .p-notice {
    display: block;
    margin: 0;
    padding: 12px 16px;
    border: 1px solid var(--rule);
    border-left: 2px solid var(--accent);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    line-height: 1.7;
    color: var(--ink-2);
  }
  .p-notice :global(p) {
    margin: 0;
  }
  .p-notice :global(p + p) {
    margin-top: 4px;
  }
  .p-notice__title {
    display: block;
    margin-bottom: 2px;
    font-weight: 600;
    color: var(--ink);
  }
  .p-notice--warn {
    border-color: var(--warn-rule);
    border-left-color: var(--warn-ink);
    color: var(--warn-ink);
  }
  .p-notice--warn .p-notice__title {
    color: var(--warn-ink);
  }
  .p-notice--error {
    border-color: var(--danger-rule);
    border-left-color: var(--danger-ink);
    color: var(--danger-ink);
  }
  .p-notice--error .p-notice__title {
    color: var(--danger-ink);
  }
  .p-notice--success {
    border-color: var(--success-rule);
    border-left-color: var(--success-ink);
  }
</style>
