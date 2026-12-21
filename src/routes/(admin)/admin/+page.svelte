<script lang="ts">
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import { onMount, untrack } from "svelte";
  import AdminApplicationQueue from "$lib/components/admin/AdminApplicationQueue.svelte";
  import AdminAttendanceQueue from "$lib/components/admin/AdminAttendanceQueue.svelte";
  import AdminEventLedger from "$lib/components/admin/AdminEventLedger.svelte";
  import AdminReviewInbox from "$lib/components/admin/AdminReviewInbox.svelte";
  import type { AdminDashboardData } from "$lib/domain/admin-dashboard";
  import { fetchAdminQueue } from "$lib/client/api";
  import { createAdminQueuePoller } from "$lib/client/admin-queue-poller";
  import type { AdminMembershipApplicationItem } from "$lib/domain/admin-dashboard";
  import type { AdminSeminarRequestItem } from "$lib/domain/admin-seminars";
  import type { AdminStudyRequestItem } from "$lib/domain/studies";

  let { data } = $props();
  // `streamed` is already settled on the server (streamed-loads.test.ts), so
  // initialize directly for SSR instead of rendering 0 counts until hydration.
  let dashboard = $state<AdminDashboardData>(
    untrack(() => ({
      applications: data.streamed.applications,
      seminarRequests: data.streamed.seminarRequests,
      studyRequests: data.streamed.studyRequests,
      events: data.streamed.events,
      attendanceQueue: data.streamed.attendanceQueue,
      withdrawals: data.streamed.withdrawnPending,
      generatedAt: data.generatedAt,
    })),
  );
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );
  let pollingError = $state<string | null>(null);

  $effect(() => {
    const { streamed, generatedAt } = data;
    dashboard = {
      applications: streamed.applications,
      seminarRequests: streamed.seminarRequests,
      studyRequests: streamed.studyRequests,
      events: streamed.events,
      attendanceQueue: streamed.attendanceQueue,
      withdrawals: streamed.withdrawnPending,
      generatedAt,
    };
  });

  async function refreshReviewQueues() {
    try {
      const [applications, seminars, studies] = await Promise.all([
        fetchAdminQueue<AdminMembershipApplicationItem>(
          "/api/admin/applications",
        ),
        fetchAdminQueue<AdminSeminarRequestItem>("/api/admin/seminar-requests"),
        fetchAdminQueue<AdminStudyRequestItem>("/api/admin/study-requests"),
      ]);
      dashboard.applications = applications.items;
      dashboard.seminarRequests = seminars.items;
      dashboard.studyRequests = studies.items;
      dashboard.generatedAt =
        [applications, seminars, studies]
          .map((response) => response.generatedAt)
          .sort()
          .at(-1) ?? dashboard.generatedAt;
      pollingError = null;
    } catch {
      pollingError =
        "신청 인박스를 새로고침하지 못했습니다. 직전 목록을 표시합니다.";
    }
  }

  onMount(() => {
    const poller = createAdminQueuePoller(refreshReviewQueues);
    poller.start();
    return () => poller.stop();
  });

  function showSuccess(message: string) {
    notice = { tone: "success", message };
  }
  function showError(message: string) {
    notice = { tone: "error", message };
  }

  function resolveApplication(
    applicationId: string,
    approved: boolean,
    mailFailed: boolean,
  ) {
    const email = dashboard.applications.find(
      (item) => item.id === applicationId,
    )?.email;
    dashboard.applications = dashboard.applications.filter(
      (item) => item.id !== applicationId,
    );
    const verdict = approved ? "승인했지만" : "반려했지만";
    // #16 / LB14-1: the verdict stands, the notice did not. A rejection has
    // already deleted the row, so this message is the last place the address
    // appears — name it for a manual follow-up.
    showSuccess(
      mailFailed
        ? `가입 신청을 ${verdict} 알림 메일은 보내지 못했습니다.${
            email ? ` 신청자(${email})에게 직접 알려 주세요.` : ""
          }`
        : approved
          ? "가입 신청을 승인했습니다."
          : "가입 신청을 반려했습니다.",
    );
    void refreshReviewQueues();
  }

  function transitionEvent(
    _eventId: string,
    operation: "activated" | "expired" | "updated" | "deleted",
  ) {
    // Children await update() first; the reloaded rows are authoritative.
    showSuccess(
      {
        activated: "이벤트를 열었습니다.",
        expired: "이벤트를 종료했습니다.",
        updated: "이벤트를 수정했습니다.",
        deleted: "이벤트를 삭제했습니다.",
      }[operation],
    );
  }

  function resolveAttendance(
    _attendanceId: string,
    operation: "approved" | "rejected" | "updated" | "deleted",
  ) {
    showSuccess(
      {
        approved: "출석을 승인해 활동 이력에 반영했습니다.",
        rejected: "출석 요청을 반려했습니다.",
        updated: "출석 시간을 수정했습니다.",
        deleted: "출석 기록을 삭제했습니다.",
      }[operation],
    );
  }
</script>

<svelte:head><title>운영 대시보드 · SNUMPS 관리자</title></svelte:head>

<article class="admin-home">
  <PageHead title="운영 대시보드" meta="관리 · 처리 대기 현황" />

  <div class="p-body">
    <dl class="p-figures desk-summary" aria-label="처리 현황">
      <div>
        <dt>가입 신청</dt>
        <dd>{dashboard.applications.length}</dd>
      </div>
      <div>
        <dt>세미나 신청</dt>
        <dd>{dashboard.seminarRequests.length}</dd>
      </div>
      <div>
        <dt>스터디 신청</dt>
        <dd>{dashboard.studyRequests.length}</dd>
      </div>
      <div>
        <dt>출석 대기</dt>
        <dd>{dashboard.attendanceQueue.length}</dd>
      </div>
      <div>
        <dt>탈퇴 유예</dt>
        <dd>{dashboard.withdrawals.length}</dd>
      </div>
      <div>
        <dt>진행 이벤트</dt>
        <dd>
          {dashboard.events.filter((event) => event.status === "active").length}
        </dd>
      </div>
    </dl>

    {#if notice}
      <div class="flash" class:error={notice.tone === "error"} role="status">
        <span>{notice.message}</span>
        <button
          class="p-btn p-btn--quiet p-btn--sm"
          aria-label="알림 닫기"
          onclick={() => (notice = null)}>×</button
        >
      </div>
    {/if}

    <div class="p-sections queues">
      <AdminApplicationQueue
        applications={dashboard.applications}
        onResolved={resolveApplication}
        onError={showError}
      />
      <AdminReviewInbox
        seminarRequests={dashboard.seminarRequests}
        studyRequests={dashboard.studyRequests}
        withdrawals={dashboard.withdrawals}
      />
      <AdminAttendanceQueue
        records={dashboard.attendanceQueue}
        onResolved={resolveAttendance}
        onError={showError}
      />
      <AdminEventLedger
        events={dashboard.events}
        onTransition={transitionEvent}
        onError={showError}
      />
    </div>

    {#if pollingError}<p
        class="p-status p-status--error polling-error"
        role="status"
      >
        {pollingError}
      </p>{/if}

    <p class="p-meta stamp">
      데이터 기준 {new Date(dashboard.generatedAt).toLocaleString("ko-KR")}
    </p>
  </div>
</article>

<style>
  .desk-summary {
    margin-bottom: 24px;
  }
  .flash {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 24px;
    padding: 6px 8px 6px 16px;
    border: 1px solid var(--success-rule);
    border-left: 2px solid var(--success-ink);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--success-ink);
  }
  .flash.error {
    border-color: var(--danger-rule);
    border-left-color: var(--danger-ink);
    color: var(--danger-ink);
  }
  .flash button {
    color: currentColor;
    font-size: 1.25rem;
  }
  .polling-error {
    margin-top: 24px;
  }
  .stamp {
    margin-top: 24px;
    text-align: right;
  }
</style>
