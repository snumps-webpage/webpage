<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Golden-ratio grid: main column 1.618fr : margin column ("방주") 1fr with a
   * thin rule on its left. Below 720px of its own width it collapses to one
   * column and the margin moves under the main block as a small note with a
   * 2px left rule (or above it with `asideFirst`).
   */
  let {
    children,
    aside,
    asideLabel = "방주",
    asideLandmark = true,
    asideFirst = false,
    align = "start",
    rule = true,
    as = "div",
    class: klass = "",
    ...rest
  }: {
    children: Snippet;
    aside?: Snippet;
    asideLabel?: string;
    /** false renders the margin as a plain div (e.g. one per list row) */
    asideLandmark?: boolean;
    /** collapsed only: put the margin above the main block */
    asideFirst?: boolean;
    align?: "start" | "end" | "center";
    /** thin rule left of the margin column */
    rule?: boolean;
    as?: string;
    class?: string;
    [key: string]: unknown;
  } = $props();
</script>

<svelte:element this={as} class="p-golden {klass}" {...rest}>
  <div
    class="p-golden__grid"
    class:aside-first={asideFirst}
    style:align-items={align}
  >
    <div class="p-golden__main">{@render children()}</div>
    {#if aside}
      {#if asideLandmark}
        <aside
          class="p-golden__aside"
          class:no-rule={!rule}
          aria-label={asideLabel}
        >
          {@render aside()}
        </aside>
      {:else}
        <div class="p-golden__aside" class:no-rule={!rule}>
          {@render aside()}
        </div>
      {/if}
    {/if}
  </div>
</svelte:element>

<style>
  .p-golden {
    container-type: inline-size;
  }
  .p-golden__grid {
    display: grid;
    grid-template-columns: var(--golden);
    column-gap: var(--gutter);
  }
  .p-golden__main {
    min-width: 0;
  }
  .p-golden__aside {
    min-width: 0;
    padding-left: 24px;
    border-left: 1px solid var(--rule);
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .p-golden__aside.no-rule {
    padding-left: 0;
    border-left: 0;
  }
  @container (max-width: 719px) {
    .p-golden__grid {
      grid-template-columns: minmax(0, 1fr);
      align-items: stretch !important;
    }
    .p-golden__aside {
      margin-top: 14px;
      padding-left: 12px;
      border-left-width: 2px;
      font-size: var(--text-xs);
    }
    .p-golden__aside.no-rule {
      padding-left: 0;
      border-left: 0;
      font-size: inherit;
    }
    .aside-first .p-golden__aside {
      order: -1;
      margin: 0 0 18px;
    }
  }
</style>
