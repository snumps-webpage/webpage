<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import SourcePendingNotice from "$lib/components/public/SourcePendingNotice.svelte";
</script>

<svelte:head
  ><title>채팅방 논의 자료 · SNUMPS</title><meta
    name="description"
    content="SNUMPS 수학 논의 PDF 아카이브입니다."
  /></svelte:head
>

<PublicPage title="채팅방 논의" meta="아카이브 · 기타" section="archive">
  <SourcePendingNotice
    detail="명세상 이관 대상은 채팅방 논의 PDF 3건이지만, 현재 작업 트리에 원본과 공개 범위 메타데이터가 없습니다. 개인 정보를 검토한 확정본만 게시합니다."
  />
  <p class="back"><a class="p-more" href="/archive/misc">← 기타 기록</a></p>
</PublicPage>

<style>
  .back {
    margin: 20px 0 0;
  }
</style>
