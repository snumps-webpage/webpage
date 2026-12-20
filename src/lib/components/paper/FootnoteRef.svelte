<script lang="ts">
  /** Superscript footnote reference that links to its MarginNote. */
  let { n, href }: { n: string | number; href?: string } = $props();
</script>

{#if href}<sup class="p-fnref"><a {href} aria-label="주석 {n}">{n}</a></sup
  >{:else}<sup class="p-fnref">{n}</sup>{/if}

<style>
  .p-fnref {
    margin-left: 1px;
    font-family: var(--font-mono);
    font-size: 0.68em;
    color: var(--accent);
  }
  .p-fnref a {
    text-decoration: none;
  }
</style>
