<script lang="ts">
  import type { AdminSeminarRequestItem } from "$lib/domain/admin-seminars";
  import type { AdminStudyRequestItem } from "$lib/domain/studies";
  import type { AdminWithdrawalQueueItem } from "$lib/domain/admin-dashboard";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  interface Props {
    seminarRequests: AdminSeminarRequestItem[];
    studyRequests: AdminStudyRequestItem[];
    withdrawals: AdminWithdrawalQueueItem[];
  }

  let { seminarRequests, studyRequests, withdrawals }: Props = $props();

  function seminarKind(kind: AdminSeminarRequestItem["kind"]) {
    return kind === "regular" ? "정기 편성" : "비정기";
  }
</script>

<section class="review-inbox" aria-labelledby="review-inbox-heading">
  <div class="p-section-head">
    <SectionHeading id="review-inbox-heading" number="§2"
      >개설 심사 인박스</SectionHeading
    >
    <span class="p-count"
      >{seminarRequests.length +
        studyRequests.length +
        withdrawals.length}건</span
    >
  </div>

  <div class="queue-grid">
    <section class="queue-panel" aria-labelledby="seminar-queue-heading">
      <header class="queue-head">
        <h3 id="seminar-queue-heading">세미나 신청</h3>
        <strong class="p-count">{seminarRequests.length}</strong>
      </header>
      {#if seminarRequests.length === 0}
        <p class="queue-empty">심사할 세미나 신청이 없습니다.</p>
      {:else}
        <ul class="queue-items">
          {#each seminarRequests as request (request.id)}
            <li>
              <span class="queue-title">{request.title}</span>
              <span class="queue-meta"
                >{seminarKind(request.kind)} · {request.requester.name} ·
                <time datetime={request.createdAt}
                  >{new Date(request.createdAt).toLocaleDateString(
                    "ko-KR",
                  )}</time
                ></span
              >
            </li>
          {/each}
        </ul>
      {/if}
      <a class="p-more" href="/admin/seminars"
        >세미나 심사·일정 작업함 열기 <span aria-hidden="true">→</span></a
      >
    </section>
    <section class="queue-panel" aria-labelledby="study-queue-heading">
      <header class="queue-head">
        <h3 id="study-queue-heading">스터디 신청</h3>
        <strong class="p-count">{studyRequests.length}</strong>
      </header>
      {#if studyRequests.length === 0}
        <p class="queue-empty">심사할 스터디 신청이 없습니다.</p>
      {:else}
        <ul class="queue-items">
          {#each studyRequests as request (request.id)}
            <li>
              <span class="queue-title">{request.title}</span>
              <span class="queue-meta"
                >{request.semester} · {request.requester.name} ·
                <time datetime={request.createdAt}
                  >{new Date(request.createdAt).toLocaleDateString(
                    "ko-KR",
                  )}</time
                ></span
              >
            </li>
          {/each}
        </ul>
      {/if}
      <a class="p-more" href="/admin/studies"
        >스터디 심사 작업함 열기 <span aria-hidden="true">→</span></a
      >
    </section>
    <section class="queue-panel" aria-labelledby="withdrawal-queue-heading">
      <header class="queue-head">
        <h3 id="withdrawal-queue-heading">탈퇴 유예</h3>
        <strong class="p-count">{withdrawals.length}</strong>
      </header>
      {#if withdrawals.length === 0}
        <p class="queue-empty">탈퇴 유예 중인 회원이 없습니다.</p>
      {:else}
        <ul class="queue-items">
          {#each withdrawals as withdrawal (withdrawal.memberId)}
            <li>
              <span class="queue-title">{withdrawal.name}</span>
              <span class="queue-meta"
                >{withdrawal.holdBy ? "보존 필요 표시" : "유예 진행 중"} ·
                <time datetime={withdrawal.graceEndsAt}
                  >{new Date(withdrawal.graceEndsAt).toLocaleDateString(
                    "ko-KR",
                  )}</time
                ></span
              >
            </li>
          {/each}
        </ul>
      {/if}
      <a class="p-more" href="/admin/members"
        >회원 권한 기록 열기 <span aria-hidden="true">→</span></a
      >
    </section>
  </div>
</section>

<style>
  .queue-grid {
    container-type: inline-size;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
    gap: 0 32px;
    border-top: 2px solid var(--rule-strong);
  }
  .queue-panel {
    display: grid;
    align-content: start;
    min-width: 0;
    padding-top: 12px;
    border-bottom: 1px solid var(--rule);
    font-family: var(--font-sans);
  }
  .queue-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--rule-strong);
  }
  .queue-head h3 {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 1rem;
    font-weight: 600;
  }
  .queue-head strong {
    font-size: 1.125rem;
    color: var(--ink);
  }
  .queue-items {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .queue-items li {
    display: grid;
    gap: 2px;
    padding: 10px 0;
    border-bottom: 1px solid var(--rule-row);
  }
  .queue-title {
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .queue-meta {
    font-size: var(--text-sm);
    color: var(--meta);
  }
  .queue-meta time {
    font-family: var(--font-mono);
  }
  .queue-empty {
    margin: 0;
    padding: 14px 0;
    font-size: 0.875rem;
    color: var(--meta);
  }
</style>
