<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Section heading with a mono number ("§1", "2.1", "제1장"). The number is
   * part of the heading's accessible name, as in a printed paper.
   */
  let {
    level = 2,
    number = "",
    id,
    size = level === 2 ? "lg" : "md",
    class: klass = "",
    children,
  }: {
    level?: 2 | 3 | 4;
    number?: string;
    id?: string;
    size?: "lg" | "md" | "sm";
    class?: string;
    children: Snippet;
  } = $props();
</script>

<svelte:element this={`h${level}`} {id} class="p-sh p-sh--{size} {klass}"
  >{#if number}<span class="p-sh__no">{number}</span>{/if}{@render children()}
</svelte:element>

<style>
  .p-sh {
    margin: 0;
    font-family: var(--font-serif);
    font-weight: 600;
    line-height: 1.4;
    color: var(--ink);
  }
  .p-sh--lg {
    font-size: clamp(1.375rem, 1.1rem + 1vw, 1.75rem);
  }
  .p-sh--md {
    font-size: clamp(1.0625rem, 1rem + 0.3vw, 1.1875rem);
  }
  .p-sh--sm {
    font-size: 1rem;
  }
  .p-sh__no {
    margin-right: 12px;
    font-family: var(--font-mono);
    font-size: 0.58em;
    font-weight: 400;
    color: var(--section-no);
    vertical-align: 0.1em;
  }
  .p-sh--md .p-sh__no,
  .p-sh--sm .p-sh__no {
    margin-right: 8px;
    font-size: 0.72em;
  }
</style>
