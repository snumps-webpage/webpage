<script lang="ts">
  import type { Snippet } from "svelte";
  import Sheet from "$lib/components/paper/Sheet.svelte";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionNav from "$lib/components/paper/SectionNav.svelte";
  import { ABOUT_NAV, ARCHIVE_NAV } from "$lib/public-navigation";

  /**
   * Public page frame: sheet, sibling-page nav (소개 or 아카이브), page head
   * (meta line, h1, lead, actions) and the body.
   */
  let {
    title,
    meta = "",
    section,
    lead,
    actions,
    children,
  }: {
    title: string;
    meta?: string;
    section?: "about" | "archive";
    lead?: Snippet;
    actions?: Snippet;
    children: Snippet;
  } = $props();
</script>

<Sheet as="article">
  {#if section === "about"}
    <SectionNav items={ABOUT_NAV} label="소개 메뉴" />
  {:else if section === "archive"}
    <SectionNav items={ARCHIVE_NAV} label="아카이브 메뉴" />
  {/if}
  <PageHead {title} {meta} {lead} {actions} class="public-head" />
  <div class="public-body">{@render children()}</div>
</Sheet>

<style>
  :global(.p-section-nav + .public-head) {
    margin-top: 32px;
  }
  .public-body {
    padding-top: 28px;
  }
  @media (max-width: 599px) {
    :global(.p-section-nav + .public-head) {
      margin-top: 20px;
    }
    .public-body {
      padding-top: 20px;
    }
  }
</style>
