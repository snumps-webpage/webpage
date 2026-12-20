<script lang="ts">
  import { page } from "$app/state";
  import Notice from "$lib/components/paper/Notice.svelte";

  let {
    title = "원본 자료 연결 대기",
    detail,
  }: { title?: string; detail: string } = $props();

  // detail은 명세·이관 상태 같은 내부 운영 정보다 — 일반 방문자·회원에게는
  // 준비 중이라는 사실만 알리고, 상세 사유는 관리자에게만 보인다.
  const isAdmin = $derived(page.data.isAdmin === true);
</script>

<Notice as="section" tone="warn" aria-labelledby="pending-source-title">
  <h2 id="pending-source-title" class="title">{title}</h2>
  {#if isAdmin}
    <p>{detail}</p>
    <p class="policy">
      자료가 없는 상태에서 내용·날짜·링크를 추정해 표시하지 않습니다.
    </p>
    <p class="policy">위 상세 사유는 관리자에게만 표시됩니다.</p>
  {:else}
    <p>자료를 준비하고 있습니다. 정리가 끝나는 대로 이 페이지에 게시됩니다.</p>
  {/if}
</Notice>

<style>
  .title {
    margin: 0 0 4px;
    font-family: var(--font-serif);
    font-size: 1.0625rem;
    font-weight: 600;
    color: var(--ink);
  }
  .policy {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
  }
</style>
