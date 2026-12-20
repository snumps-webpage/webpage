<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import SourcePendingNotice from "$lib/components/public/SourcePendingNotice.svelte";
</script>

<svelte:head
  ><title>자금 내역 · SNUMPS</title><meta
    name="description"
    content="SNUMPS 자금 내역 공개 열람 페이지입니다."
  /></svelte:head
>

<PublicPage title="자금 내역" meta="공개 문서 · 재정" section="about">
  <SourcePendingNotice
    detail="명세는 Google Sheets 외부 링크를 공개하도록 확정했지만 현재 저장소에 확정된 열람 URL이 없습니다. 임의의 시트를 연결하지 않고 운영진이 확정한 공개 URL을 기다립니다."
  />
</PublicPage>
