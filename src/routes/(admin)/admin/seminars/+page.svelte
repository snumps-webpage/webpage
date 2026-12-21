<script lang="ts">
  import { onMount } from "svelte";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import AdminSeminarRecordEditor, {
    type SeminarRecordFormState,
  } from "$lib/components/admin/AdminSeminarRecordEditor.svelte";
  import SeminarPublicationCard from "$lib/components/admin/SeminarPublicationCard.svelte";
  import SeminarReviewCard from "$lib/components/admin/SeminarReviewCard.svelte";
  import SeminarScheduleDialog from "$lib/components/admin/SeminarScheduleDialog.svelte";
  import type {
    AdminSeminarItem,
    AdminSeminarOperationResult,
    AdminSeminarRequestItem,
  } from "$lib/domain/admin-seminars";
  import { fetchAdminQueue } from "$lib/client/api";
  import { createAdminQueuePoller } from "$lib/client/admin-queue-poller";

  let { data, form } = $props();

  // Load data is the record authority; successful actions re-run it and this
  // writable derived resyncs (the poller may overwrite it in between).
  let requests: AdminSeminarRequestItem[] = $derived([
    ...data.dashboard.requests,
  ]);
  const seminars = $derived(data.dashboard.seminars);
  const seminarsByStatus = $derived.by(() => {
    const groups: Record<
      "unscheduled" | "scheduled" | "published" | "cancelled",
      AdminSeminarItem[]
    > = {
      unscheduled: [],
      scheduled: [],
      published: [],
      cancelled: [],
    };
    for (const item of seminars) {
      groups[item.publicationStatus]?.push(item);
    }
    return groups;
  });
  const records = $derived(data.records);
  let selectedSeminar = $state<AdminSeminarItem | null>(null);
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );
  let pollingError = $state<string | null>(null);

  async function refreshRequests() {
    try {
      const response = await fetchAdminQueue<AdminSeminarRequestItem>(
        "/api/admin/seminar-requests",
      );
      requests = response.items;
      pollingError = null;
    } catch {
      pollingError =
        "세미나 신청 큐를 새로고침하지 못했습니다. 직전 목록을 표시합니다.";
    }
  }

  onMount(() => {
    const poller = createAdminQueuePoller(refreshRequests);
    poller.start();
    return () => poller.stop();
  });

  function showError(message: string) {
    notice = { tone: "error", message };
  }

  /**
   * 카드가 돌려주는 결과를 문장으로 옮긴다. 예전에는 네 곳 모두 결과를 버려서
   * 일정 확정·공개·취소 어느 것도 "됐다"는 말을 남기지 않았다 — 카드가 다른
   * 칸으로 옮겨 가는 것이 유일한 신호였다.
   */
  function handleSeminarTransition(result: AdminSeminarOperationResult) {
    if (result.operation === "scheduled") {
      notice = {
        tone: "success",
        message: result.mailFailed
          ? "일정을 저장했지만 변경 공지 발송에 실패했습니다. 같은 값으로 다시 저장해도 재발송되지 않으니, 회원에게 직접 알려 주세요."
          : "일정을 저장했습니다. 공개하면 전 회원에게 안내 메일이 나갑니다.",
      };
    } else if (result.operation === "published") {
      notice = {
        tone: "success",
        message: result.mailFailed
          ? '세미나를 공개했습니다. 다만 전 회원 공지 발송에 실패했습니다 — 카드의 "공지 재발송"으로 다시 보낼 수 있습니다.'
          : "세미나를 공개했습니다. 전 회원에게 확정 일정 안내를 보냈습니다.",
      };
    } else if (result.operation === "cancelled") {
      notice = {
        tone: "success",
        message: result.mailFailed
          ? "세미나를 취소했습니다. 다만 취소 공지 발송에 실패했습니다 — 회원에게는 별도로 알려 주세요."
          : "세미나를 취소했습니다. 회원·공개 화면에서는 사라지고 관리자 화면에만 남습니다.",
      };
    }
  }

  /**
   * The backend approval creates 활동·출석 이벤트 in the same chain (§7-2),
   * so a review verdict is the only board transition; the reloaded data
   * carries the new published seminar and record.
   */
  // 승인은 더 이상 메일을 보내지 않는다 — 전 회원 공지는 공개 시점 한 번뿐이다.
  // 예전 문구는 발송하지도 않은 메일을 발송했다고 알리고 있었다.
  function handleTransition(
    operation: "approved" | "rejected",
    requestId: string,
    mailFailed: boolean,
  ) {
    requests = requests.filter((item) => item.id !== requestId);
    // #16 / LB14-1: the verdict's notice to the presenter can fail; the
    // verdict itself stands.
    if (mailFailed) {
      notice = {
        tone: "success",
        message:
          operation === "approved"
            ? "세미나를 승인했지만 알림 메일은 보내지 못했습니다. 발표자에게 직접 알려 주세요."
            : "세미나 신청을 반려했지만 알림 메일은 보내지 못했습니다. 발표자에게 직접 알려 주세요.",
      };
    } else if (operation === "approved") {
      notice = {
        tone: "success",
        message:
          "세미나를 승인했습니다. 일정을 확정한 뒤 공개하면 전 회원에게 안내 메일이 나갑니다.",
      };
    } else {
      notice = { tone: "success", message: "세미나 신청을 반려했습니다." };
    }
    void refreshRequests();
  }
</script>

<svelte:head>
  <title>세미나 운영 · SNUMPS 관리자</title>
</svelte:head>

<article class="admin-seminars">
  <PageHead title="세미나 운영" meta="관리 · 심사 → 일정 → 공개">
    {#snippet lead()}
      <p>승인과 일정 공개를 분리해, 지금 처리해야 할 다음 작업만 보여줍니다.</p>
    {/snippet}
    {#snippet actions()}
      <a href="/admin/seminar-series" class="p-btn">세미나 회차·출석 관리</a>
    {/snippet}
  </PageHead>

  <div class="p-body p-sections">
    <div class="summary-block">
      <dl class="p-figures" aria-label="세미나 운영 현황">
        <div>
          <dt>심사 대기</dt>
          <dd>{requests.length}</dd>
        </div>
        <div>
          <dt>일정 미정</dt>
          <dd>{seminarsByStatus.unscheduled.length}</dd>
        </div>
        <div>
          <dt>공개 준비</dt>
          <dd>{seminarsByStatus.scheduled.length}</dd>
        </div>
        <div>
          <dt>공개됨</dt>
          <dd>{seminarsByStatus.published.length}</dd>
        </div>
      </dl>

      {#if notice}
        <div class="flash" data-tone={notice.tone} role="status">
          <p>{notice.message}</p>
          <button
            type="button"
            class="p-btn p-btn--quiet p-btn--sm"
            aria-label="알림 닫기"
            onclick={() => (notice = null)}>×</button
          >
        </div>
      {/if}
    </div>

    <section class="workflow-board" aria-label="세미나 작업함">
      <div class="workflow-column">
        <div class="p-section-head">
          <SectionHeading number="§1" size="md">심사 대기</SectionHeading>
          <span class="p-count">{requests.length}건</span>
        </div>
        <p class="column-description">
          주제와 발표자를 검토하고 정기·비정기 구분을 확정합니다.
        </p>
        <div class="column-items">
          {#each requests as request (request.id)}
            <SeminarReviewCard
              {request}
              onTransition={handleTransition}
              onError={showError}
            />
          {:else}
            <p class="p-empty">심사할 신청이 없습니다.</p>
          {/each}
        </div>
      </div>

      <div class="workflow-column">
        <div class="p-section-head">
          <SectionHeading number="§2" size="md">일정 미정</SectionHeading>
          <span class="p-count">{seminarsByStatus.unscheduled.length}건</span>
        </div>
        <p class="column-description">
          승인된 발표자와 조율한 일시·장소를 입력합니다.
        </p>
        <div class="column-items">
          {#each seminarsByStatus.unscheduled as seminar (seminar.id)}
            <SeminarPublicationCard
              {seminar}
              onSchedule={(item) => (selectedSeminar = item)}
              onTransition={handleSeminarTransition}
              onError={showError}
            />
          {:else}
            <p class="p-empty">일정을 입력할 세미나가 없습니다.</p>
          {/each}
        </div>
      </div>

      <div class="workflow-column">
        <div class="p-section-head">
          <SectionHeading number="§3" size="md">공개 준비</SectionHeading>
          <span class="p-count">{seminarsByStatus.scheduled.length}건</span>
        </div>
        <p class="column-description">
          일정을 최종 확인하고 활동·출석 이벤트를 엽니다.
        </p>
        <div class="column-items">
          {#each seminarsByStatus.scheduled as seminar (seminar.id)}
            <SeminarPublicationCard
              {seminar}
              onSchedule={(item) => (selectedSeminar = item)}
              onTransition={handleSeminarTransition}
              onError={showError}
            />
          {:else}
            <p class="p-empty">공개를 기다리는 세미나가 없습니다.</p>
          {/each}
        </div>
      </div>
    </section>

    <section>
      <div class="p-section-head">
        <SectionHeading number="§4">공개된 세미나</SectionHeading>
        <p class="p-count">
          공개 시 확정 일정 안내 · 공개 후 변경 시 변경 안내
        </p>
      </div>
      <div class="card-grid">
        {#each seminarsByStatus.published as seminar (seminar.id)}
          <SeminarPublicationCard
            {seminar}
            onSchedule={(item) => (selectedSeminar = item)}
            onTransition={handleSeminarTransition}
            onError={showError}
          />
        {:else}
          <p class="p-empty">공개된 세미나가 없습니다.</p>
        {/each}
      </div>
    </section>

    {#if seminarsByStatus.cancelled.length > 0}
      <section class="cancelled-section">
        <div class="p-section-head">
          <SectionHeading number="§5">취소된 세미나</SectionHeading>
          <p class="p-count">
            회원·공개 아카이브에서는 보이지 않습니다 · 출석 기록은 보존
          </p>
        </div>
        <div class="card-grid">
          {#each seminarsByStatus.cancelled as seminar (seminar.id)}
            <SeminarPublicationCard
              {seminar}
              onSchedule={(item) => (selectedSeminar = item)}
              onTransition={handleSeminarTransition}
              onError={showError}
            />
          {/each}
        </div>
      </section>
    {/if}

    <AdminSeminarRecordEditor
      {records}
      currentTerm={data.currentTerm}
      form={form as SeminarRecordFormState | null}
      number={seminarsByStatus.cancelled.length > 0 ? "§6" : "§5"}
    />

    <footer class="data-freshness">
      {#if pollingError}
        <p class="p-status p-status--error" role="status">{pollingError}</p>
      {/if}
      <p class="p-meta">
        데이터 기준 시각 {new Date(data.dashboard.generatedAt).toLocaleString(
          "ko-KR",
        )}
      </p>
    </footer>
  </div>
</article>

{#if selectedSeminar}
  {#key selectedSeminar.id}
    <SeminarScheduleDialog
      seminar={selectedSeminar}
      onSaved={(result) => {
        selectedSeminar = null;
        handleSeminarTransition(result);
      }}
      onClose={() => (selectedSeminar = null)}
    />
  {/key}
{/if}

<style>
  .summary-block {
    display: grid;
    gap: 16px;
  }
  .flash {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 8px 8px 16px;
    border: 1px solid var(--success-rule);
    border-left: 2px solid var(--success-ink);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    line-height: 1.6;
    color: var(--ink);
  }
  .flash[data-tone="error"] {
    border-color: var(--danger-rule);
    border-left-color: var(--danger-ink);
    color: var(--danger-ink);
  }
  .flash p {
    margin: 0;
  }
  .flash button {
    flex: 0 0 auto;
    font-size: 1.2rem;
  }

  .workflow-board {
    container-type: inline-size;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 40px 32px;
    align-items: start;
  }
  .workflow-column {
    min-width: 0;
  }
  .workflow-column .p-section-head {
    margin-bottom: 4px;
  }
  .column-description {
    margin: 0 0 12px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--ink-3);
  }
  .column-items {
    display: grid;
    min-width: 0;
  }
  .card-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
    gap: 0 32px;
  }
  .cancelled-section {
    opacity: 0.8;
  }
  .data-freshness {
    display: grid;
    gap: 6px;
    justify-items: end;
    padding-block: 1.7rem;
    border-top: 1px solid var(--rule-control);
    text-align: right;
  }

  @media (max-width: 1023px) {
    .workflow-board {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
