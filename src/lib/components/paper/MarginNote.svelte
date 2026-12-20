<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * A margin note or footnote: small sans text led by a mono navy mark
   * ("1", "개정", "신설"). Inside Golden's margin it inherits the rule; set
   * `ruled` when it stands alone in the main column (phone style note).
   */
  let {
    mark = "",
    id,
    ruled = false,
    children,
  }: {
    mark?: string;
    id?: string;
    ruled?: boolean;
    children: Snippet;
  } = $props();
</script>

<p {id} class="p-note" class:ruled>
  {#if mark}<span class="p-note__mark">{mark}</span>
  {/if}{@render children()}
</p>

<style>
  .p-note {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  :global(.p-note + .p-note) {
    margin-top: 6px;
  }
  .p-note__mark {
    margin-right: 6px;
    font-family: var(--font-mono);
    color: var(--accent);
  }
  .ruled {
    padding-left: 12px;
    border-left: 2px solid var(--rule);
  }
</style>
