<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import SourcePendingNotice from "$lib/components/public/SourcePendingNotice.svelte";
</script>

<svelte:head
  ><title>Integration Bee · SNUMPS</title><meta
    name="description"
    content="SNUMPS Integration Bee 활동 기록입니다."
  /></svelte:head
>

<PublicPage title="Integration Bee" meta="아카이브 · 기타" section="archive">
  <SourcePendingNotice
    detail="Integration Bee 안내문과 결과 원본이 현재 작업 트리에 없습니다. 행사 연도·공개 범위·첨부 자산을 확정한 후 내용을 게시합니다."
  />
  <p class="back"><a class="p-more" href="/archive/misc">← 기타 기록</a></p>
</PublicPage>

<style>
  .back {
    margin: 20px 0 0;
  }
</style>
