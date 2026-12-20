<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * The centred page sheet: max 1120px, 32px side padding (20px on phones).
   * It is a size container, so children can use `@container` queries.
   */
  let {
    as = "div",
    class: klass = "",
    children,
    ...rest
  }: {
    as?: string;
    class?: string;
    children: Snippet;
    [key: string]: unknown;
  } = $props();
</script>

<svelte:element this={as} class="p-sheet {klass}" {...rest}>
  {@render children()}
</svelte:element>

<style>
  .p-sheet {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--sheet-max);
    margin-inline: auto;
    padding: 48px var(--sheet-pad) 80px;
    container-type: inline-size;
  }
  @media (max-width: 599px) {
    .p-sheet {
      padding-block: 28px 48px;
    }
  }
</style>
