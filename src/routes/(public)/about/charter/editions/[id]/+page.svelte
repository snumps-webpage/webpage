<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import CharterDocument from "$lib/components/charter/CharterDocument.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import { MISSING_DATE } from "$lib/charter-view";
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

<PublicPage
  title={heading}
  meta={e.state === "current"
    ? "판 · 현행"
    : e.state === "scheduled"
      ? "판 · 시행 예정"
      : "판 · 지난 판"}
  section="about"
>
  <Notice
    as="aside"
    tone={e.state === "past" ? "warn" : "info"}
    class="edition-banner {e.state}"
    aria-label="이 판의 시행 기간"
  >
    {#if e.state === "current"}
      <Tag tone="accent">현행</Tag>
      {#if e.from}{e.from}부터 시행 중인 판입니다.{:else}지금 시행 중인
        판입니다(시행일
        {MISSING_DATE}).{/if}
    {:else if e.state === "scheduled"}
      <Tag tone="accent">시행 예정</Tag>
      {e.from ?? MISSING_DATE}부터 시행됩니다.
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
  </Notice>

  <CharterDocument document={data.document} />
</PublicPage>

<style>
  .links {
    display: block;
    margin-top: 4px;
    font-size: var(--text-sm);
  }
  :global(.edition-banner) {
    margin-bottom: 8px;
  }
</style>
