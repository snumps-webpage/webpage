<script lang="ts">
  import { enhance } from "$app/forms";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import type {
    DashboardActivityItem,
    DashboardOperationResult,
  } from "$lib/domain/dashboard";
  import {
    dashboardActivityErrorMessage,
    dashboardActivityState,
  } from "$lib/domain/dashboard";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";

  let {
    initialActivities,
    semesters,
    selectedSemester,
  }: {
    initialActivities: DashboardActivityItem[];
    semesters: string[];
    selectedSemester: string;
  } = $props();

  let activities = $state([...untrack(() => initialActivities)]);
  let typeFilter = $state("all");
  let processingEventId = $state<string | null>(null);
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );

  const activityTypes = $derived([
    ...new Set(activities.map((item) => item.type)),
  ]);
  const filteredActivities = $derived(
    typeFilter === "all"
      ? activities
      : activities.filter((item) => item.type === typeFilter),
  );
  const attendedCount = $derived(
    activities.filter((item) => item.attended).length,
  );
  const pendingCount = $derived(
    activities.filter((item) => item.pendingAttendance).length,
  );

  const DATE_FMT = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  function formatDate(value: string) {
    return DATE_FMT.format(new Date(value));
  }

  const STATE_LABELS = {
    available: "신청 가능",
    applied: "신청됨",
    pending: "출석 확인 대기",
    attended: "출석",
    absent: "미출석",
    scheduled: "예정",
  } as const;

  const STATE_TONES = {
    available: "neutral",
    applied: "accent",
    pending: "warn",
    attended: "accent",
    absent: "danger",
    scheduled: "muted",
  } as const;

  function switchSemester(semester: string) {
    const next = new URL(page.url);
    next.searchParams.set("semester", semester);
    goto(`${next.pathname}${next.search}`);
  }

  function activityEnhancer(eventId: string) {
    processingEventId = eventId;
    notice = null;
    return async ({
      result,
    }: {
      result: import("@sveltejs/kit").ActionResult;
    }) => {
      processingEventId = null;
      if (result.type === "success") {
        const payload = result.data as DashboardOperationResult;
        if (
          payload.operation === "activityApplied" ||
          payload.operation === "activityCancelled"
        ) {
          activities = activities.map((item) =>
            item.id === payload.activity.id ? payload.activity : item,
          );
          notice = {
            tone: "success",
            message:
              payload.operation === "activityApplied"
                ? "활동 참여를 신청했습니다."
                : "활동 참여 신청을 취소했습니다.",
          };
        }
        return;
      }
      const payload =
        result.type === "failure" ? (result.data as { error?: string }) : null;
      notice = {
        tone: "error",
        message: dashboardActivityErrorMessage(payload?.error),
      };
    };
  }
</script>

<section class="p-section activity-ledger" aria-labelledby="ledger-heading">
  <div class="p-section__head ledger-head">
    <SectionHeading number="§1" id="ledger-heading">활동과 출석</SectionHeading>
    <div class="ledger-controls">
      <label>
        <span class="p-label">학기</span>
        <select
          class="p-select"
          value={selectedSemester}
          onchange={(event) => switchSemester(event.currentTarget.value)}
        >
          {#each semesters as semester (semester)}<option value={semester}
              >{semester}</option
            >{/each}
        </select>
      </label>
      <label>
        <span class="p-label">종류</span>
        <select class="p-select" bind:value={typeFilter}>
          <option value="all">전체</option>
          {#each activityTypes as type (type)}<option value={type}
              >{type}</option
            >{/each}
        </select>
      </label>
    </div>
  </div>

  <dl class="ledger-summary">
    <div>
      <dt>전체</dt>
      <dd>{activities.length}</dd>
    </div>
    <div>
      <dt>출석 확정</dt>
      <dd>{attendedCount}</dd>
    </div>
    <div>
      <dt>확인 대기</dt>
      <dd>{pendingCount}</dd>
    </div>
  </dl>

  {#if notice}
    <Notice
      tone={notice.tone === "error" ? "error" : "success"}
      role="status"
      class="ledger-notice"
    >
      <p>{notice.message}</p>
      <button
        type="button"
        class="notice-close"
        aria-label="알림 닫기"
        onclick={() => (notice = null)}>×</button
      >
    </Notice>
  {/if}

  <ul class="p-items" aria-label={`${selectedSemester} 활동 목록`}>
    {#each filteredActivities as activity (activity.id)}
      {@const state = dashboardActivityState(activity)}
      <li class="p-item activity-row" data-state={state}>
        <div class="p-item__body">
          <p class="p-item__meta">
            <time datetime={activity.startsAt}
              >{formatDate(activity.startsAt)}</time
            >
            · {activity.type}
          </p>
          <p class="p-item__title">
            {#if activity.detailUrl}<a href={activity.detailUrl}
                >{activity.title}</a
              >{:else}{activity.title}{/if}
          </p>
        </div>
        <div class="p-item__actions">
          <span class="activity-state" data-state={state}
            ><Tag tone={STATE_TONES[state]}>{STATE_LABELS[state]}</Tag></span
          >
          {#if activity.eventId && activity.canApply}
            <form
              method="POST"
              action={activity.isApplied
                ? "?/cancelActivity"
                : "?/applyActivity"}
              use:enhance={() => activityEnhancer(activity.eventId!)}
            >
              <input type="hidden" name="eventId" value={activity.eventId} />
              <button
                class="p-btn p-btn--sm"
                class:p-btn--outline={!activity.isApplied}
                disabled={processingEventId === activity.eventId}
              >
                {processingEventId === activity.eventId
                  ? "처리 중…"
                  : activity.isApplied
                    ? "신청 취소"
                    : "참여 신청"}
              </button>
            </form>
          {/if}
        </div>
      </li>
    {:else}
      <li class="p-empty">조건에 맞는 활동이 없습니다.</li>
    {/each}
  </ul>
</section>

<style>
  .ledger-head {
    align-items: end;
  }
  .ledger-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  .ledger-controls label {
    display: block;
    min-width: 7.5rem;
  }
  .ledger-controls .p-label {
    margin-bottom: 4px;
  }
  .ledger-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 24px;
    margin: 0 0 14px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--meta);
  }
  .ledger-summary div {
    display: flex;
    gap: 8px;
    align-items: baseline;
  }
  .ledger-summary dd {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    color: var(--ink);
  }
  :global(.ledger-notice) {
    display: flex !important;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 14px !important;
    padding-block: 4px !important;
  }
  .notice-close {
    flex: none;
    width: var(--touch);
    min-height: var(--touch);
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font-family: var(--font-sans);
    font-size: 1.1rem;
    cursor: pointer;
  }
  .p-item__title a {
    color: var(--ink);
  }
  .p-item__title a:hover {
    color: var(--accent);
  }
  .p-items .p-empty {
    border-bottom: 1px solid var(--rule);
  }
</style>
