<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import DataTable from "$lib/components/paper/DataTable.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import type { TableColumn } from "$lib/components/paper/types";
  import { ACTIVITY_TYPES, type ActivityType } from "$lib/constants";

  let { data } = $props();
  let query = $state("");
  let selectedType = $state<"all" | ActivityType>("all");
  const DATE_FMT = new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeZone: "Asia/Seoul",
  });
  const indexedActivities = $derived(
    [...data.activities]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((activity) => ({
        activity,
        search:
          `${activity.title}\n${activity.type}\n${activity.date}`.toLocaleLowerCase(
            "ko-KR",
          ),
      })),
  );
  const activities = $derived.by(() => {
    const normalized = query.trim().toLocaleLowerCase("ko-KR");
    return indexedActivities
      .filter(
        ({ activity, search }) =>
          (selectedType === "all" || activity.type === selectedType) &&
          (!normalized || search.includes(normalized)),
      )
      .map(({ activity }) => activity);
  });

  const columns: TableColumn[] = [
    { id: "date", label: "날짜", mono: true },
    { id: "type", label: "유형" },
    { id: "title", label: "활동명", rowHeader: true },
  ];

  function dateLabel(value: string) {
    // value is a full ISO datetime from the activities table, or a bare date.
    const parsed = new Date(
      value.includes("T") ? value : `${value}T00:00:00+09:00`,
    );
    if (Number.isNaN(parsed.getTime())) return value;
    return DATE_FMT.format(parsed);
  }
</script>

<svelte:head
  ><title>활동 대장 · SNUMPS 아카이브</title><meta
    name="description"
    content="참석자 명단을 제외한 SNUMPS 공개 활동 연대기입니다."
  /></svelte:head
>

<PublicPage title="활동 대장" meta="아카이브 · 활동" section="archive">
  {#snippet lead()}
    <p>
      기존 활동 유형을 그대로 쓰며, 공개 화면에는 참석자 명단이나 ID를 싣지
      않습니다.
    </p>
  {/snippet}

  {#if data.dataAvailable}
    <section class="filters" aria-label="활동 필터">
      <label class="filter-search"
        ><span class="p-label">검색</span><input
          class="p-input"
          type="search"
          bind:value={query}
          placeholder="제목, 날짜 또는 유형"
        /></label
      >
      <label
        ><span class="p-label">활동 유형</span><select
          class="p-select"
          bind:value={selectedType}
          ><option value="all">전체</option
          >{#each ACTIVITY_TYPES as type (type)}<option value={type}
              >{type}</option
            >{/each}</select
        ></label
      >
      <span class="count" aria-live="polite"
        >{activities.length} / {data.activities.length}</span
      >
    </section>

    <DataTable
      {columns}
      rows={activities}
      rowId={(a) => a.id}
      number={1}
      caption="공개 활동 연대기 (최근순)"
      empty="검색 조건에 맞는 활동이 없습니다."
    >
      {#snippet cell(activity, col)}
        {#if col.id === "date"}<time datetime={activity.date}
            >{dateLabel(activity.date)}</time
          >{:else if col.id === "type"}<Tag>{activity.type}</Tag
          >{:else}{activity.title}{/if}
      {/snippet}
    </DataTable>
  {:else}
    <Notice tone="error" role="alert"
      >기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</Notice
    >
  {/if}
</PublicPage>

<style>
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 12px 16px;
    margin-bottom: 24px;
  }
  .filters label {
    flex: 0 1 12rem;
    min-width: 0;
  }
  .filters .filter-search {
    flex: 1 1 18rem;
    max-width: 28rem;
  }
  .count {
    padding-bottom: 12px;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--meta);
  }
  time {
    white-space: nowrap;
  }
</style>
