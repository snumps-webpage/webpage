<script lang="ts">
  import type { Snippet } from "svelte";
  import Sheet from "$lib/components/paper/Sheet.svelte";
  import PageHead from "$lib/components/paper/PageHead.svelte";

  /**
   * Signed-in page frame (member and applicant pages, the dashboard): sheet,
   * optional local nav above the head (회원 설정 메뉴), page head (meta line,
   * h1, lead, actions) and the body. The public pages use PublicPage.
   */
  let {
    title,
    meta = "",
    lead,
    actions,
    nav,
    children,
  }: {
    title: string;
    meta?: string;
    lead?: Snippet;
    actions?: Snippet;
    nav?: Snippet;
    children: Snippet;
  } = $props();
</script>

<Sheet as="article">
  {#if nav}{@render nav()}{/if}
  <PageHead {title} {meta} {lead} {actions} class="member-head" />
  <div class="member-body">{@render children()}</div>
</Sheet>

<style>
  :global(.p-section-nav + .member-head) {
    margin-top: 32px;
  }
  .member-body {
    padding-top: 28px;
  }
  @media (max-width: 599px) {
    :global(.p-section-nav + .member-head) {
      margin-top: 20px;
    }
    .member-body {
      padding-top: 20px;
    }
  }
</style>
