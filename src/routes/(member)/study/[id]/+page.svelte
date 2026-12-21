<script lang="ts">
  import { enhance } from "$app/forms";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import { isStudyClosed, STUDY_STATUS_LABELS } from "$lib/domain/studies";

  let { data } = $props();
  const study = $derived(data.study);
  const relationship = $derived(
    study.isOrganizer
      ? ("organizer" as const)
      : study.isParticipant
        ? ("participant" as const)
        : study.isPending
          ? ("pending" as const)
          : ("none" as const),
  );
  const participantCount = $derived(study.participantNames.length);
  const canJoin = $derived(
    relationship === "none" && study.status === "recruiting",
  );
  let processing = $state(false);
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );

  // #4/#20: a closed study's roster is fixed — the server refuses a leave.
  const closed = $derived(isStudyClosed(study.status));
  const statusLabel = $derived(STUDY_STATUS_LABELS[study.status]);
  const relationshipLabel = $derived(
    {
      organizer: "주최자",
      participant: "참여 중",
      pending: "승인 대기",
      none: "미참여",
    }[relationship],
  );

  function actionEnhancer(kind: "join" | "leave") {
    processing = true;
    notice = null;
    return async ({
      result,
      update,
    }: {
      result: import("@sveltejs/kit").ActionResult;
      update: () => Promise<void>;
    }) => {
      processing = false;
      if (result.type === "success") {
        await update();
        notice =
          kind === "join"
            ? {
                tone: "success",
                message: "참여 신청을 보냈습니다. 주최자 승인을 기다려 주세요.",
              }
            : { tone: "success", message: "스터디 참여 상태를 해제했습니다." };
        return;
      }
      const data =
        result.type === "failure"
          ? (result.data as { error?: string; message?: string })
          : null;
      notice = {
        tone: "error",
        message:
          data?.message ?? data?.error ?? "참여 상태를 변경하지 못했습니다.",
      };
    };
  }
</script>

<svelte:head><title>{study.title} · SNUMPS 스터디</title></svelte:head>

<MemberPage
  title={study.title}
  meta={`스터디 · ${study.semester} · ${statusLabel}`}
>
  {#if notice}
    <Notice
      tone={notice.tone === "error" ? "error" : "success"}
      role="status"
      class="detail-notice"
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

  <Golden asideLabel="참여 상태" asideFirst>
    <section aria-labelledby="abstract-heading">
      <SectionHeading number="§1" id="abstract-heading" class="detail-heading"
        >진행 내용</SectionHeading
      >
      <p class="description">{study.description}</p>
      <dl class="p-dl detail-dl">
        <dt>교재·자료</dt>
        <dd>{study.textbook}</dd>
        <dt>주최자</dt>
        <dd>
          {study.organizers
            .map((member) => `${member.name} · ${member.department}`)
            .join(", ")}
        </dd>
        <dt>운영 방식</dt>
        <dd>{study.note}</dd>
      </dl>
      <p class="back"><a class="p-btn" href="/study">스터디 목록</a></p>
    </section>

    {#snippet aside()}
      <div class="enrollment-sheet">
        <h2 class="p-kicker">참여 상태</h2>
        <dl class="p-dl detail-index">
          <dt>학기</dt>
          <dd class="p-mono">{study.semester}</dd>
          <dt>상태</dt>
          <dd>{statusLabel}</dd>
          <dt>참여자</dt>
          <dd class="p-mono">{participantCount}</dd>
        </dl>
        <p class="relationship-stamp" data-relationship={relationship}>
          <Tag
            tone={relationship === "pending"
              ? "warn"
              : relationship === "none"
                ? "muted"
                : "accent"}>{relationshipLabel}</Tag
          >
        </p>

        {#if relationship === "organizer"}
          <p>
            이 스터디의 주최자입니다. 참여자 승인과 회차·출석 관리는 관리
            화면에서 진행합니다.
          </p>
          <a
            class="p-btn p-btn--primary p-btn--block"
            href={`/study/${study.id}/manage`}>스터디 관리</a
          >
        {:else if closed && relationship !== "none"}
          <p>
            {study.status === "cancelled" ? "취소된" : "종료된"} 스터디입니다. 참여
            상태는 더 바꿀 수 없습니다.
          </p>
        {:else if relationship === "participant"}
          <p>
            현재 참여자로 등록되어 있습니다. 나가면 참여자 명단에서 즉시
            제외됩니다.
          </p>
          <form
            method="POST"
            action="?/leave"
            use:enhance={() => actionEnhancer("leave")}
          >
            <button
              class="p-btn p-btn--danger p-btn--block"
              disabled={processing}
              onclick={(event) => {
                if (!confirm("이 스터디에서 나가시겠습니까?"))
                  event.preventDefault();
              }}>스터디 나가기</button
            >
          </form>
        {:else if relationship === "pending"}
          <p>
            주최자가 참여 신청을 검토하고 있습니다. 승인 전에는 신청을 취소할 수
            있습니다.
          </p>
          <form
            method="POST"
            action="?/leave"
            use:enhance={() => actionEnhancer("leave")}
          >
            <button class="p-btn p-btn--block" disabled={processing}
              >참여 신청 취소</button
            >
          </form>
        {:else if canJoin}
          <p>
            참여 신청을 보내면 주최자의 승인을 거쳐 참여자 명단에 추가됩니다.
          </p>
          <form
            method="POST"
            action="?/join"
            use:enhance={() => actionEnhancer("join")}
          >
            <button
              class="p-btn p-btn--primary p-btn--block"
              disabled={processing}>참여 신청</button
            >
          </form>
        {:else}
          <p>현재는 새 참여 신청을 받지 않습니다.</p>
        {/if}
      </div>
    {/snippet}
  </Golden>
</MemberPage>

<style>
  :global(.detail-notice) {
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
  :global(.detail-heading) {
    margin-bottom: 14px !important;
  }
  .description {
    margin: 0;
    max-width: 44em;
    font-size: var(--text-body);
    line-height: var(--leading-read);
    color: var(--ink);
  }
  .detail-dl {
    margin-top: 24px;
    padding-top: 16px;
    border-top: 1px solid var(--rule);
  }
  .back {
    margin: 24px 0 0;
  }
  .enrollment-sheet h2 {
    font-weight: 400;
  }
  .detail-index {
    font-size: var(--text-sm);
  }
  .relationship-stamp {
    margin: 16px 0 10px;
  }
  .enrollment-sheet > p {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .enrollment-sheet form,
  .enrollment-sheet > a {
    margin-top: 12px;
  }
</style>
