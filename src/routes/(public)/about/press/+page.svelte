<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import SourcePendingNotice from "$lib/components/public/SourcePendingNotice.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Button from "$lib/components/paper/Button.svelte";
</script>

<svelte:head
  ><title>홍보 자료 · SNUMPS</title><meta
    name="description"
    content="SNUMPS 홍보문, 포스터와 현재 가입 경로입니다."
  /></svelte:head
>

<PublicPage title="홍보 자료" meta="공개 문서 · 홍보" section="about">
  <Golden
    as="section"
    class="current-action"
    align="center"
    rule={false}
    asideLandmark={false}
    aria-labelledby="apply-title"
  >
    <SectionHeading number="§1" id="apply-title"
      >신규 회원 가입 신청</SectionHeading
    >
    <p class="text">
      이전 Google Form 링크는 쓰지 않고 웹 신청서로 연결합니다.
    </p>
    {#snippet aside()}
      <Button href="/signup" variant="primary">가입 신청</Button>
    {/snippet}
  </Golden>
  <SourcePendingNotice
    detail="기존 홍보문과 포스터 원본은 현재 작업 트리에 없습니다. 원본을 이관할 때 구 홍보문의 전화번호를 마스킹하고 가입 링크를 이 페이지의 /signup으로 교체합니다."
  />
</PublicPage>

<style>
  :global(.current-action) {
    margin-bottom: 28px;
    padding-bottom: 28px;
    border-bottom: 1px solid var(--rule);
  }
  .text {
    margin: 8px 0 0;
    font-size: var(--text-body);
    line-height: 1.8;
    color: var(--ink-2);
  }
</style>
