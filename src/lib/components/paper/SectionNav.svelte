<script lang="ts">
  import { page } from "$app/state";

  /**
   * Local navigation between sibling pages (소개 · 회칙 · 회장단 …): a quiet
   * row of text links under the page head; the current one carries the 2px
   * navy underline. Longest matching prefix is current.
   */
  let {
    items,
    label,
  }: { items: readonly { href: string; label: string }[]; label: string } =
    $props();

  const current = $derived.by(() => {
    const path = page.url?.pathname ?? "";
    let best = "";
    for (const { href } of items)
      if (
        (path === href || path.startsWith(`${href}/`)) &&
        href.length > best.length
      )
        best = href;
    return best;
  });
</script>

<nav class="p-section-nav" aria-label={label}>
  <ul>
    {#each items as item (item.href)}
      <li>
        <a
          href={item.href}
          aria-current={item.href === current ? "page" : undefined}
          >{item.label}</a
        >
      </li>
    {/each}
  </ul>
</nav>

<style>
  .p-section-nav {
    margin: 0 0 8px;
    border-bottom: 1px solid var(--rule);
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 0 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch);
    padding: 0 10px;
    text-decoration: none;
  }
  li:first-child a {
    padding-left: 0;
  }
  a[aria-current="page"] {
    color: var(--ink);
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
</style>
