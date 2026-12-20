<script lang="ts">
  import type { PublicDirectoryEntry } from "$lib/public-navigation";
  import Tag from "$lib/components/paper/Tag.svelte";

  /** Contents list of a public section: numbered entries with ruled rows. */
  let { entries }: { entries: PublicDirectoryEntry[] } = $props();
</script>

<ol class="directory">
  {#each entries as entry, index (entry.href)}
    <li>
      <span class="no">{String(index + 1).padStart(2, "0")}</span>
      <div class="body">
        <h2><a href={entry.href}>{entry.title}</a></h2>
        <p>{entry.description}</p>
      </div>
      {#if entry.status === "source-pending"}
        <Tag tone="muted" class="status">원본 대기</Tag>
      {/if}
    </li>
  {/each}
</ol>

<style>
  .directory {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
  }
  li {
    position: relative;
    display: grid;
    grid-template-columns: 3rem minmax(0, 1fr) auto;
    gap: 0 16px;
    align-items: baseline;
    padding: 18px 0;
    border-bottom: 1px solid var(--rule-row);
  }
  li:last-child {
    border-bottom: 0;
  }
  .no {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--section-no);
  }
  h2 {
    margin: 0;
    font-size: 1.1875rem;
    font-weight: 600;
    line-height: 1.45;
  }
  h2 a {
    color: var(--ink);
    text-decoration: none;
  }
  /* the whole row is the link's hit area */
  h2 a::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  li:hover h2 a {
    color: var(--accent);
    text-decoration: underline;
  }
  p {
    margin: 4px 0 0;
    max-width: 40em;
    font-size: var(--text-ui);
    line-height: 1.75;
    color: var(--ink-2);
  }
  li :global(.status) {
    position: relative;
  }
  @media (max-width: 599px) {
    li {
      grid-template-columns: 2.25rem minmax(0, 1fr);
    }
    li :global(.status) {
      grid-column: 2;
      justify-self: start;
      margin-top: 8px;
    }
  }
</style>
