<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Page title block: mono meta line, serif h1, optional lead and actions,
   * closed by the strong 2px ink rule.
   */
  let {
    title,
    meta = "",
    id,
    lead,
    actions,
    class: klass = "",
  }: {
    title: string;
    meta?: string;
    id?: string;
    lead?: Snippet;
    actions?: Snippet;
    class?: string;
  } = $props();
</script>

<header class="p-head {klass}">
  <div class="p-head__text">
    {#if meta}<p class="p-meta p-head__meta">{meta}</p>{/if}
    <h1 {id} class="p-head__title">{title}</h1>
    {#if lead}<div class="p-head__lead">{@render lead()}</div>{/if}
  </div>
  {#if actions}<div class="p-head__actions">{@render actions()}</div>{/if}
</header>

<style>
  .p-head {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: 16px 24px;
    padding-bottom: 22px;
    border-bottom: 2px solid var(--rule-strong);
  }
  .p-head__text {
    flex: 1 1 28rem;
    min-width: 0;
  }
  .p-head__meta {
    margin-bottom: 10px;
  }
  .p-head__title {
    margin: 0;
    font-family: var(--font-serif);
    font-size: clamp(1.75rem, 1.2rem + 2.2vw, 2.75rem);
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: -0.02em;
    overflow-wrap: anywhere;
    word-break: keep-all;
  }
  .p-head__lead {
    margin-top: 14px;
    max-width: 42em;
    font-size: var(--text-body);
    line-height: 1.85;
    color: var(--ink-2);
  }
  .p-head__lead :global(p) {
    margin: 0;
  }
  .p-head__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    font-family: var(--font-sans);
  }
</style>
