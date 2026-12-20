<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import PublicIndexList from "$lib/components/public/PublicIndexList.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import { studyIndexItems } from "$lib/domain/public-content";

  let { data } = $props();
  const items = $derived(studyIndexItems(data.studies));
</script>

<svelte:head>
  <title>스터디 기록 · SNUMPS 아카이브</title>
  <meta
    name="description"
    content="SNUMPS 스터디의 분야, 교재, 설명과 공개 자료 목록입니다."
  />
</svelte:head>

<PublicPage title="스터디 기록" meta="아카이브 · 스터디" section="archive">
  {#snippet lead()}
    <p>
      운영자 전달 제안, 참여 대기 명단, 출석자 ID는 공개 화면에 싣지 않습니다.
    </p>
  {/snippet}
  {#if data.dataAvailable}
    <PublicIndexList
      {items}
      searchLabel="스터디 검색"
      emptyLabel="검색 조건에 맞는 스터디가 없습니다."
    />
  {:else}
    <Notice tone="error" role="alert"
      >기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</Notice
    >
  {/if}
</PublicPage>
