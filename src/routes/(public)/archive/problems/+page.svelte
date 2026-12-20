<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import SourcePendingNotice from "$lib/components/public/SourcePendingNotice.svelte";
</script>

<svelte:head
  ><title>문제 창작 자료 · SNUMPS</title><meta
    name="description"
    content="SNUMPS 문제 창작 PDF 아카이브입니다."
  /></svelte:head
>

<PublicPage title="문제 창작" meta="아카이브 · 기타" section="archive">
  <SourcePendingNotice
    detail="명세상 이관 대상은 문제 창작 PDF 15건이지만, 현재 작업 트리에는 파일과 제목·학기 메타데이터가 없습니다. 데이터 이관 후 다운로드 목록을 제공합니다."
  />
  <p class="back"><a class="p-more" href="/archive/misc">← 기타 기록</a></p>
</PublicPage>

<style>
  .back {
    margin: 20px 0 0;
  }
</style>
