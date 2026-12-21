<script lang="ts">
  import { enhance } from "$app/forms";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Button from "$lib/components/paper/Button.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import { STUDY_STATUS_LABELS, type StudyStatus } from "$lib/domain/studies";

  let { data } = $props();
  const studies = $derived(data.studies);
  const transferOffers = $derived(data.transferOffers);
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );
  let processingStudyId = $state<string | null>(null);

  function statusLabel(status: StudyStatus) {
    return STUDY_STATUS_LABELS[status];
  }

  const STATUS_TONES = {
    recruiting: "warn",
    ongoing: "accent",
    finished: "muted",
    cancelled: "muted",
  } as const satisfies Record<StudyStatus, string>;

  function relationshipLabel(
    relationship: (typeof studies)[number]["myState"],
  ) {
    return {
      organizer: "주최자",
      participant: "참여 중",
      pending: "승인 대기",
      none: "미참여",
    }[relationship];
  }

  function transferEnhancer(studyId: string, accepted: boolean) {
    processingStudyId = studyId;
    return async ({
      result,
      update,
    }: {
      result: import("@sveltejs/kit").ActionResult;
      update: () => Promise<void>;
    }) => {
      processingStudyId = null;
      if (result.type === "success") {
        await update();
        notice = {
          tone: "success",
          message: accepted
            ? "주최자 역할을 수락했습니다. 이제 스터디를 관리할 수 있습니다."
            : "주최자 전달 제안을 거절했습니다.",
        };
        return;
      }
      const data =
        result.type === "failure"
          ? (result.data as { error?: string; message?: string })
          : null;
      notice = {
        tone: "error",
        message: data?.message ?? data?.error ?? "제안을 처리하지 못했습니다.",
      };
    };
  }
</script>

<svelte:head><title>스터디 · SNUMPS</title></svelte:head>

<MemberPage title="스터디" meta={`스터디 · ${studies.length}개`}>
  {#snippet lead()}
    <p>참여 중인 스터디와 주최자 작업을 한곳에서 확인합니다.</p>
  {/snippet}
  {#snippet actions()}
    <Button href="/study/apply" variant="primary">개설 신청</Button>
  {/snippet}

  {#if notice}
    <Notice
      tone={notice.tone === "error" ? "error" : "success"}
      role="status"
      class="study-notice"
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

  {#if transferOffers.length}
    <section class="p-section transfer-inbox" aria-label="주최자 전달 제안">
      <SectionHeading level={2} size="md">주최자 전달 제안</SectionHeading>
      <ul class="p-items">
        {#each transferOffers as offer (offer.studyId)}
          <li class="p-item">
            <div class="p-item__body">
              <p class="p-item__meta">
                {new Date(offer.requestedAt).toLocaleString("ko-KR")}
              </p>
              <p class="p-item__title">{offer.studyTitle}</p>
              <p class="offer-note">
                {offer.fromName} 님이 주최자 역할을 전달하려 합니다.
              </p>
            </div>
            <div class="p-item__actions">
              <form
                method="POST"
                action="?/declineTransfer"
                use:enhance={() => transferEnhancer(offer.studyId, false)}
              >
                <input type="hidden" name="studyId" value={offer.studyId} />
                <button
                  class="p-btn p-btn--sm"
                  disabled={processingStudyId === offer.studyId}>거절</button
                >
              </form>
              <form
                method="POST"
                action="?/acceptTransfer"
                use:enhance={() => transferEnhancer(offer.studyId, true)}
              >
                <input type="hidden" name="studyId" value={offer.studyId} />
                <button
                  class="p-btn p-btn--sm p-btn--primary"
                  disabled={processingStudyId === offer.studyId}>수락</button
                >
              </form>
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <section class="p-section" aria-label="스터디 목록">
    <ul class="p-items study-list">
      {#each studies as study (study.id)}
        <li class="study-card" data-status={study.status}>
          <div class="card-head">
            <div class="p-item__body">
              <p class="p-item__meta">
                {study.semester} · {relationshipLabel(study.myState)}
              </p>
              <h2 class="p-item__title card-title">{study.title}</h2>
            </div>
            <Tag tone={STATUS_TONES[study.status]}
              >{statusLabel(study.status)}</Tag
            >
          </div>
          <p class="description">{study.description}</p>
          <dl class="p-dl card-meta">
            <dt>교재</dt>
            <dd>{study.textbook}</dd>
            <dt>주최자</dt>
            <dd>{study.organizerNames.join(", ")}</dd>
            <dt>참여자</dt>
            <dd>{study.participantCount}명</dd>
          </dl>
          <div class="p-item__actions card-actions">
            <a class="p-btn p-btn--sm" href={`/study/${study.id}`}>상세 보기</a>
            {#if study.myState === "organizer"}
              <a
                class="p-btn p-btn--sm p-btn--primary"
                href={`/study/${study.id}/manage`}>스터디 관리</a
              >
            {/if}
          </div>
        </li>
      {:else}
        <li class="p-empty">참여 중인 스터디가 없습니다.</li>
      {/each}
    </ul>
  </section>

  <p class="p-meta generated-at">
    데이터 기준 {new Date(data.generatedAt).toLocaleString("ko-KR")}
  </p>
</MemberPage>

<style>
  :global(.study-notice) {
    display: flex !important;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 20px !important;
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
  .transfer-inbox :global(.p-sh) {
    margin-bottom: 10px;
  }
  .offer-note {
    margin: 4px 0 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--ink-2);
  }
  .study-card {
    display: grid;
    gap: 12px;
    padding: 20px 0;
    border-bottom: 1px solid var(--rule);
  }
  .study-card[data-status="ongoing"] {
    box-shadow: inset 2px 0 0 var(--accent);
    padding-left: 16px;
  }
  .card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px 16px;
  }
  .card-title {
    font-size: 1.1875rem;
  }
  .description {
    margin: 0;
    max-width: 44em;
    font-size: var(--text-body);
    line-height: 1.8;
    color: var(--ink-2);
  }
  .card-actions {
    justify-content: flex-end;
  }
  .study-list .p-empty {
    border-bottom: 1px solid var(--rule);
  }
  .generated-at {
    margin-top: 24px;
    font-size: var(--text-xs);
    text-align: right;
  }
</style>
