<script lang="ts">
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import PublicDirectoryNav from "$lib/components/public/PublicDirectoryNav.svelte";
  import CharterDocument from "$lib/components/charter/CharterDocument.svelte";
  import { MISSING_DATE } from "$lib/charter-view";
  import { ABOUT_NAV } from "$lib/public-navigation";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const e = $derived(data.edition);
  const heading = $derived(
    e.amendment
      ? `${e.documentTitle} · ${e.amendment.text}`
      : `${e.documentTitle} 최초 판`,
  );
</script>

<svelte:head><title>{heading} · 서울대학교 수학문제연구회</title></svelte:head>

<article class="paper-document static-paper">
  <ManuscriptHeader
    title={heading}
    subtitle="Charter Edition"
    figure="Document P-4c · Charter Edition"
  />
  <PublicDirectoryNav items={[...ABOUT_NAV]} />

  <aside class="edition-banner {e.state}" aria-label="이 판의 시행 기간">
    {#if e.state === "current"}
      <strong>현행</strong> —
      {#if e.from}{e.from}부터 시행 중인 판입니다.{:else}지금 시행 중인
        판입니다(시행일
        {MISSING_DATE}).{/if}
    {:else if e.state === "scheduled"}
      <strong>시행 예정</strong> — {e.from ?? MISSING_DATE}부터 시행됩니다.
    {:else}
      이 판은 {e.from ?? `시행일 ${MISSING_DATE}`}부터
      {#if e.to}{e.to}까지{:else}다음 판 시행 전까지(일자 미기록){/if} 시행됐습니다.
      {#if e.next}
        다음 판:
        {#if e.next.href}<a href={e.next.href}>{e.next.text}</a>{:else}{e.next
            .text}{/if}.
      {/if}
    {/if}
    <span class="links">
      {#if e.amendment?.href}<a href={e.amendment.href}>이 판을 만든 개정</a> ·
      {/if}
      <a href={e.documentHref}>현행 {e.documentTitle}</a> ·
      <a href="/about/charter/history">개정 이력</a>
    </span>
  </aside>

  <CharterDocument document={data.document} />
</article>

<style>
  .edition-banner {
    margin: 0 0 1.2rem;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--latex-rule);
    border-left: 3px solid var(--latex-muted);
    font-size: 0.8rem;
    line-height: 1.7;
  }
  .edition-banner.current,
  .edition-banner.scheduled {
    border-left-color: var(--latex-accent);
  }
  .edition-banner a {
    color: var(--latex-accent);
  }
  .links {
    display: block;
    color: var(--latex-muted);
    font-size: 0.72rem;
  }
</style>
