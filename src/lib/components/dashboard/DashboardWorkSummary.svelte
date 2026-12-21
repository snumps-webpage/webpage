<script lang="ts">
  import type { Snippet } from "svelte";
  import type { DashboardRequestItem } from "$lib/domain/dashboard";
  import {
    STUDY_STATUS_LABELS,
    type StudyRelationship,
    type StudyStatus,
  } from "$lib/domain/studies";
  import Button from "$lib/components/paper/Button.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";

  interface WorkStudyItem {
    id: string;
    title: string;
    semester: string;
    status: StudyStatus;
    relationship: StudyRelationship;
    canManage: boolean;
  }

  /**
   * 대시보드 본문: 주최자 전달 제안(있을 때), `children`(대시보드는 여기에
   * §1 활동과 출석을 둔다), §2 내 스터디, §3 개설 신청.
   */
  let {
    requests,
    studies,
    pendingTransfer,
    children,
  }: {
    requests: DashboardRequestItem[];
    studies: WorkStudyItem[];
    pendingTransfer: { studyTitle: string; fromMemberName: string } | null;
    children?: Snippet;
  } = $props();

  function requestStatus(status: DashboardRequestItem["status"]) {
    return {
      pending: "심사 대기",
      approved: "승인",
      rejected: "반려",
      withdrawn: "철회",
      cancelled: "취소됨",
    }[status];
  }

  const REQUEST_TONE = {
    pending: "warn",
    approved: "accent",
    rejected: "danger",
    withdrawn: "muted",
    cancelled: "muted",
  } as const;

  function studyRelation(study: WorkStudyItem) {
    return {
      organizer: "주최",
      participant: "참여",
      pending: "참여 승인 대기",
      none: "미참여",
    }[study.relationship];
  }
</script>

{#if pendingTransfer}
  <Notice tone="warn" title="주최자 전달 제안" class="transfer-callout">
    <p>
      <b>{pendingTransfer.studyTitle}</b>의 {pendingTransfer.fromMemberName} 님이
      주최자 역할을 전달하려 합니다.
    </p>
    <p class="transfer-action">
      <Button href="/study" variant="outline" class="p-btn--sm">확인</Button>
    </p>
  </Notice>
{/if}

{@render children?.()}

<section class="p-section" aria-labelledby="dash-studies">
  <div class="p-section__head">
    <SectionHeading number="§2" id="dash-studies">내 스터디</SectionHeading>
    <a class="p-more" href="/study">전체 보기</a>
  </div>
  <ul class="p-items">
    {#each studies as study (study.id)}
      <li class="p-item">
        <div class="p-item__body">
          <p class="p-item__meta">
            {study.semester} · {studyRelation(study)} · {STUDY_STATUS_LABELS[
              study.status
            ]}
          </p>
          <p class="p-item__title">{study.title}</p>
        </div>
        <a
          class="p-more"
          href={study.canManage
            ? `/study/${study.id}/manage`
            : `/study/${study.id}`}>{study.canManage ? "관리" : "상세"}</a
        >
      </li>
    {:else}
      <li class="p-empty">참여 중인 스터디가 없습니다.</li>
    {/each}
  </ul>
  <a class="p-more" href="/study">스터디 찾아보기 →</a>
</section>

<section class="p-section" aria-labelledby="dash-requests">
  <div class="p-section__head">
    <SectionHeading number="§3" id="dash-requests">개설 신청</SectionHeading>
    <a class="p-more" href="/seminar/apply">세미나 신청</a>
  </div>
  <ul class="p-items">
    {#each requests as request (request.id)}
      <li class="p-item">
        <div class="p-item__body">
          <p class="p-item__meta">
            {request.type === "seminar" ? "세미나" : "스터디"}
          </p>
          <p class="p-item__title">{request.title}</p>
        </div>
        <div class="p-item__actions">
          <span data-status={request.status}
            ><Tag tone={REQUEST_TONE[request.status]}
              >{requestStatus(request.status)}</Tag
            ></span
          >{#if request.actionPath}<a class="p-more" href={request.actionPath}
              >관리</a
            >{/if}
        </div>
      </li>
    {:else}
      <li class="p-empty">개설 신청 내역이 없습니다.</li>
    {/each}
  </ul>
  <a class="p-more" href="/study/apply">스터디 개설 신청 →</a>
</section>

<style>
  :global(.transfer-callout) {
    margin-bottom: 32px !important;
  }
  .transfer-action {
    margin-top: 8px !important;
  }
  .p-items .p-empty {
    border-bottom: 1px solid var(--rule);
  }
</style>
