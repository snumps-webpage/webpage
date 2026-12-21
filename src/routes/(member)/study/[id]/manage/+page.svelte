<script lang="ts">
  import { enhance } from "$app/forms";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import StudyRosterPanel from "$lib/components/study/StudyRosterPanel.svelte";
  import StudySessionTimeline from "$lib/components/study/StudySessionTimeline.svelte";
  import StudyTransferPanel from "$lib/components/study/StudyTransferPanel.svelte";
  import {
    isStudyClosed,
    nextStudyStatuses,
    STUDY_STATUS_LABELS,
    type StudyStatus,
  } from "$lib/domain/studies";

  let { data } = $props();
  const study = $derived(data.study);
  const participants = $derived(data.participants);
  const pendingParticipants = $derived(data.pendingParticipants);
  const sessions = $derived(data.sessions);
  // §6-4 / #4/#20: finished and cancelled are terminal — every organizer
  // mutation locks with them (the server refuses too); attendance stays open.
  const canMutate = $derived(!isStudyClosed(study.status));
  // The one transition rule — the server enforces the same function.
  const nextStatuses = $derived(nextStudyStatuses(study.status));
  const transferCandidates = $derived(
    data.members.filter((member) => !study.organizerIds.includes(member.id)),
  );
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );
  let statusProcessing = $state(false);

  const statusLabel = $derived(STUDY_STATUS_LABELS[study.status]);

  /** How each transition is offered — which ones exist is nextStudyStatuses'. */
  const TRANSITIONS: Record<
    StudyStatus,
    {
      label: string;
      tone: "primary" | "plain" | "danger";
      fallback: string;
      confirm?: string;
    }
  > = {
    recruiting: {
      label: "모집 다시 열기",
      tone: "plain",
      fallback: "스터디 상태를 변경하지 못했습니다.",
    },
    ongoing: {
      label: "진행 시작",
      tone: "primary",
      fallback: "스터디를 시작하지 못했습니다.",
    },
    finished: {
      label: "스터디 종료",
      tone: "danger",
      fallback: "스터디를 종료하지 못했습니다.",
      confirm:
        "스터디를 종료하면 새 회차를 만들거나 참여자를 변경할 수 없고, 대기 중인 참여 신청과 주최자 변경 제안은 사라집니다. 종료하시겠습니까?",
    },
    cancelled: {
      label: "스터디 취소",
      tone: "danger",
      fallback: "스터디를 취소하지 못했습니다.",
      confirm:
        "한 번도 진행하지 않은 스터디를 취소합니다. 취소한 스터디는 다시 열 수 없고, 대기 중인 참여 신청과 주최자 변경 제안은 사라집니다. 취소하시겠습니까?",
    },
  };

  function showError(message: string) {
    notice = { tone: "error", message };
  }

  function showNotice(message: string) {
    notice = { tone: "success", message };
  }

  function statusEnhancer(next: StudyStatus, fallback: string) {
    statusProcessing = true;
    return async ({
      result,
      update,
    }: {
      result: import("@sveltejs/kit").ActionResult;
      update: () => Promise<void>;
    }) => {
      statusProcessing = false;
      if (result.type === "success") {
        await update();
        showNotice(
          `스터디 상태를 ‘${STUDY_STATUS_LABELS[next]}’ 상태로 변경했습니다.`,
        );
        return;
      }
      const data =
        result.type === "failure"
          ? (result.data as {
              error?: string;
              message?: string;
              issues?: { status?: string };
            })
          : null;
      showError(
        data?.issues?.status ?? data?.message ?? data?.error ?? fallback,
      );
    };
  }
</script>

<svelte:head>
  <title>{study.title} 관리 · SNUMPS</title>
</svelte:head>

<MemberPage
  title={study.title}
  meta={`스터디 관리 · ${study.semester} · ${statusLabel}`}
>
  <Golden asideLabel="스터디 상태">
    <section aria-labelledby="summary-heading">
      <SectionHeading number="§1" id="summary-heading" class="manage-heading"
        >개요</SectionHeading
      >
      <p class="description">{study.description}</p>
      <dl class="p-dl summary-dl">
        <dt>교재</dt>
        <dd>{study.textbook}</dd>
        <dt>운영 메모</dt>
        <dd>{study.note}</dd>
      </dl>
    </section>

    {#snippet aside()}
      <h2 class="p-kicker">스터디 상태</h2>
      <dl class="p-dl study-index">
        <dt>학기</dt>
        <dd class="p-mono">{study.semester}</dd>
        <dt>상태</dt>
        <dd>{statusLabel}</dd>
        <dt>참여자</dt>
        <dd class="p-mono">{participants.length}</dd>
        <dt>회차</dt>
        <dd class="p-mono">{sessions.length}</dd>
      </dl>
      <div class="status-control">
        {#each nextStatuses as next (next)}
          {@const transition = TRANSITIONS[next]}
          <form
            method="POST"
            action="?/setStudyStatus"
            use:enhance={() => statusEnhancer(next, transition.fallback)}
          >
            <input type="hidden" name="status" value={next} />
            <button
              class="p-btn p-btn--sm p-btn--block"
              class:p-btn--primary={transition.tone === "primary"}
              class:p-btn--danger={transition.tone === "danger"}
              disabled={statusProcessing}
              onclick={(event) => {
                if (transition.confirm && !confirm(transition.confirm)) {
                  event.preventDefault();
                }
              }}>{transition.label}</button
            >
          </form>
        {:else}
          <p>
            {study.status === "cancelled" ? "취소된" : "종료된"} 스터디입니다. 회차와
            참여자 변경이 잠겼고, 출석부 정정만 할 수 있습니다.
          </p>
        {/each}
      </div>
    {/snippet}
  </Golden>

  {#if notice}
    <Notice
      tone={notice.tone === "error" ? "error" : "success"}
      role="status"
      class="manage-notice"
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

  <StudySessionTimeline
    studyId={study.id}
    {sessions}
    canEdit={canMutate}
    onNotice={showNotice}
    onError={showError}
  />
  <StudyRosterPanel
    {pendingParticipants}
    {participants}
    organizerIds={study.organizerIds}
    canManage={canMutate}
    onNotice={showNotice}
    onError={showError}
  />

  <StudyTransferPanel
    pendingTransfer={study.pendingTransfer}
    candidates={transferCandidates}
    canTransfer={canMutate}
    onNotice={showNotice}
    onError={showError}
  />

  <footer class="manage-footer">
    <a href="/study" class="p-btn">스터디 목록</a>
    <span class="p-meta"
      >데이터 기준 {new Date(data.generatedAt).toLocaleString("ko-KR")}</span
    >
  </footer>
</MemberPage>

<style>
  :global(.manage-heading) {
    margin-bottom: 14px !important;
  }
  .description {
    margin: 0;
    max-width: 44em;
    line-height: var(--leading-read);
  }
  .summary-dl {
    margin-top: 20px;
    padding-top: 14px;
    border-top: 1px solid var(--rule);
  }
  .study-index {
    font-size: var(--text-sm);
  }
  .status-control {
    display: grid;
    gap: 8px;
    margin-top: 18px;
  }
  .status-control form {
    margin: 0;
  }
  .status-control p {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  :global(.manage-notice) {
    display: flex !important;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 28px !important;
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
  .manage-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 44px;
    padding-top: 16px;
    padding-bottom: 1.7rem;
    border-top: 2px solid var(--rule-strong);
  }
  .manage-footer .p-meta {
    font-size: var(--text-xs);
  }
</style>
