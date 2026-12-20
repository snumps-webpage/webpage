<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import PublicIndexList from "$lib/components/public/PublicIndexList.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import { seminarIndexItems } from "$lib/domain/public-content";

  let { data } = $props();
  const items = $derived(seminarIndexItems(data.seminars));
</script>

<svelte:head>
  <title>세미나 기록 · SNUMPS 아카이브</title>
  <meta
    name="description"
    content="SNUMPS 세미나의 제목, 발표자, 선수지식, 일정과 공개 자료 목록입니다."
  />
</svelte:head>

<PublicPage title="세미나 기록" meta="아카이브 · 세미나" section="archive">
  {#snippet lead()}
    <p>
      일정까지 공개된 세미나 기록만 싣습니다. 신청자 정보와 출석자 명단은
      포함하지 않습니다.
    </p>
  {/snippet}
  {#if data.dataAvailable}
    <PublicIndexList
      {items}
      searchLabel="세미나 검색"
      emptyLabel="검색 조건에 맞는 세미나가 없습니다."
    />
  {:else}
    <Notice tone="error" role="alert"
      >기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</Notice
    >
  {/if}
</PublicPage>
