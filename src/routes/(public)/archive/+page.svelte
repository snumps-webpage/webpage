<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import PublicDirectoryGrid from "$lib/components/public/PublicDirectoryGrid.svelte";
  import { ARCHIVE_DIRECTORY } from "$lib/public-navigation";
</script>

<svelte:head>
  <title>활동 아카이브 · 서울대학교 수학문제연구회</title>
  <meta
    name="description"
    content="SNUMPS 세미나, 스터디, 활동, 갤러리와 프로젝트 기록입니다."
  />
</svelte:head>

<PublicPage title="활동 아카이브" meta="공개 기록 · 목차" section="archive">
  {#snippet lead()}
    <p>
      세미나·스터디·문제 창작·문제 풀이 등 지난 활동의 기록입니다. 참석자 ID와
      운영 상태는 공개 화면에 싣지 않습니다.
    </p>
  {/snippet}
  <PublicDirectoryGrid entries={ARCHIVE_DIRECTORY} />
</PublicPage>
