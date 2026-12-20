<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import PublicDirectoryGrid from "$lib/components/public/PublicDirectoryGrid.svelte";
  import { ABOUT_DIRECTORY } from "$lib/public-navigation";
</script>

<svelte:head>
  <title>동아리 소개 · 서울대학교 수학문제연구회</title>
  <meta
    name="description"
    content="SNUMPS 회칙, 역대 회장단, 선거, 홍보 및 자금 자료 목록입니다."
  />
</svelte:head>

<PublicPage title="동아리 소개" meta="공개 문서 · 목차" section="about">
  {#snippet lead()}
    <p>
      서울대학교 수학문제연구회의 공적 문서와 임원 기록을 한 곳에서 찾을 수
      있도록 모았습니다. 회칙은 판마다 보존하고, 회장단은 회원 직책 기록에서
      가져옵니다.
    </p>
  {/snippet}
  <PublicDirectoryGrid entries={ABOUT_DIRECTORY} />
</PublicPage>
