<script lang="ts">
  import { enhance } from "$app/forms";
  import { actionErrorText } from "$lib/domain/api";
  import { termOfDateString } from "$lib/domain/term";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  let { data, form } = $props();

  type ConnectableActivity = (typeof data.activities)[number];

  let searchQuery = $state("");
  let selectedSemester = $state("all");
  let selectedEvent = $state<ConnectableActivity | null>(null);

  let filteredActivities = $derived(
    data.activities.filter((a) => {
      const matchesSearch = a.name
        .toLowerCase()
        .includes(searchQuery.toLowerCase());

      let matchesSemester = true;
      if (selectedSemester !== "all") {
        const sem = termOfDateString(a.date);
        matchesSemester = sem === selectedSemester;
      }

      return matchesSearch && matchesSemester;
    }),
  );

  function selectEvent(event: ConnectableActivity) {
    selectedEvent = event;
  }
</script>

<article class="connect">
  <PageHead title="기존 이벤트 연결하기" meta="관리 · 이벤트 연결">
    {#snippet lead()}
      <p>
        기존 활동 이력은 그대로 두고, 선택한 활동에 새 출석 세션을 연결합니다.
      </p>
    {/snippet}
  </PageHead>

  <div class="p-body">
    {#if form?.error}<p
        class="p-status p-status--error form-error"
        role="alert"
      >
        {actionErrorText(form, "처리하지 못했습니다.")}
      </p>{/if}

    <section aria-labelledby="connect-index-heading">
      <div class="p-section-head">
        <SectionHeading number="§1" id="connect-index-heading"
          >활동 목록</SectionHeading
        >
        <p class="p-count">{filteredActivities.length}건</p>
      </div>
      <div class="p-toolbar filter-bar">
        <input
          class="p-input search"
          type="text"
          bind:value={searchQuery}
          aria-label="이벤트 명 검색"
          placeholder="이벤트 명 검색..."
        />
        <select
          bind:value={selectedSemester}
          class="p-select semester"
          aria-label="학기"
        >
          <option value="all">전체 학기</option>
          {#each data.semesters as sem (sem)}
            <option value={sem}>{sem}학기</option>
          {/each}
        </select>
      </div>

      <div class="list-container">
        {#if filteredActivities.length === 0}
          <p class="p-empty">검색 결과가 없습니다.</p>
        {:else}
          <div class="event-grid">
            {#each filteredActivities as activity (activity.id)}
              <button
                type="button"
                class="event-card"
                class:selected={selectedEvent?.id === activity.id}
                aria-pressed={selectedEvent?.id === activity.id}
                onclick={() => selectEvent(activity)}
              >
                <span class="p-tag">{activity.type}</span>
                <span class="event-name">{activity.name}</span>
                <span class="event-date">{activity.date}</span>
                <span class="event-date"
                  >기존 참석 {activity.attendeeCount}명</span
                >
              </button>
            {/each}
          </div>
        {/if}
      </div>
    </section>

    <div class="p-actions footer-actions">
      <a href="/admin" class="p-btn">취소</a>

      <form method="POST" action="?/publish" use:enhance>
        {#if selectedEvent}
          <input type="hidden" name="activityId" value={selectedEvent.id} />
        {/if}
        <button class="p-btn p-btn--primary" disabled={!selectedEvent}
          >발행</button
        >
      </form>
    </div>
  </div>
</article>

<style>
  .form-error {
    margin-bottom: 16px;
  }
  .filter-bar {
    align-items: center;
    justify-content: flex-start;
  }
  .filter-bar .search {
    flex: 1 1 16rem;
    width: auto;
  }
  .filter-bar .semester {
    flex: 0 1 12rem;
    width: auto;
  }
  .list-container {
    height: min(54vh, 26rem);
    overflow-y: auto;
    padding-block: 12px;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
  }
  .event-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 190px), 1fr));
    gap: 8px;
  }
  .event-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-start;
    gap: 6px;
    min-height: var(--touch);
    padding: 10px 12px;
    border: 1px solid var(--rule);
    background: var(--paper);
    color: var(--ink);
    font-family: var(--font-sans);
    text-align: left;
    cursor: pointer;
  }
  .event-card:hover {
    border-color: var(--accent);
  }
  .event-card.selected {
    border-color: var(--accent);
    border-left: 2px solid var(--accent);
    padding-left: 11px;
    background: var(--accent-wash);
  }
  .event-name {
    font-family: var(--font-serif);
    font-weight: 600;
    line-height: 1.4;
  }
  .event-date {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .footer-actions {
    padding-top: 16px;
  }
  .footer-actions form {
    margin: 0;
  }
  @media (max-width: 560px) {
    .filter-bar .search,
    .filter-bar .semester {
      flex: 1 1 100%;
    }
  }
</style>
