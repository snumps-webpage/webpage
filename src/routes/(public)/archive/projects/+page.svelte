<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import PublicIndexList from "$lib/components/public/PublicIndexList.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import { projectIndexItems } from "$lib/domain/public-content";

  let { data } = $props();
  const items = $derived(projectIndexItems(data.projects));
</script>

<svelte:head>
  <title>회원 프로젝트 · SNUMPS 아카이브</title>
  <meta
    name="description"
    content="SNUMPS 회원이 공개한 수학·개발 프로젝트 목록입니다."
  />
</svelte:head>

<PublicPage title="회원 프로젝트" meta="아카이브 · 프로젝트" section="archive">
  {#snippet lead()}
    <p>회원 기록에 공개 프로젝트를 등록한 경우에만 표시합니다.</p>
  {/snippet}
  {#if data.dataAvailable}
    <PublicIndexList
      {items}
      searchLabel="프로젝트 검색"
      emptyLabel="검색 조건에 맞는 프로젝트가 없습니다."
    />
  {:else}
    <Notice tone="error" role="alert"
      >프로젝트 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</Notice
    >
  {/if}
</PublicPage>
