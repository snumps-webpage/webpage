<script lang="ts">
  import { enhance } from "$app/forms";
  import { formatKstSchedule, formatKstTime } from "$lib/domain/date-format";
  import type {
    AdminSeminarItem,
    AdminSeminarOperationResult,
  } from "$lib/domain/admin-seminars";

  interface Props {
    seminar: AdminSeminarItem;
    onSchedule: (seminar: AdminSeminarItem) => void;
    onTransition: (result: AdminSeminarOperationResult) => void;
    onError: (message: string) => void;
  }

  let { seminar, onSchedule, onTransition, onError }: Props = $props();
  let processing = $state(false);

  /**
   * 실패를 한 문장으로 뭉개면 "다시 누르세요"와 "권한이 없습니다"가 같은 말이
   * 된다. 서버가 코드를 보내 주므로 그대로 옮긴다.
   */
  function cancelFailure(result: { data?: unknown }) {
    const code = (result.data as { error?: string } | undefined)?.error;
    if (code === "CONFLICT")
      return "이미 시작된 세미나입니다. 화면을 새로고침한 뒤 다시 시도해 주세요.";
    if (code === "FORBIDDEN") return "이 세미나를 취소할 권한이 없습니다.";
    if (code === "UNAUTHORIZED")
      return "로그인이 풀렸습니다. 다시 로그인한 뒤 시도해 주세요.";
    if (code === "NOT_FOUND") return "이미 삭제된 세미나입니다.";
    return "세미나를 취소하지 못했습니다.";
  }

  /**
   * 시작 여부는 **누르는 시각**으로 판단한다. 화면이 로드될 때 서버가 계산한
   * 값을 그대로 쓰면, 그 사이에 시작 시각이 지난 세미나는 두 번째 확인 없이
   * 전송되고 서버가 409로 거절한다 — 새로고침 전에는 몇 번을 눌러도 같다.
   * 일정을 잃은 공개 행은 이미 치른 것으로 읽는다(서버와 같은 규칙).
   */
  function hasStartedNow() {
    if (!seminar.schedule) return seminar.publicationStatus === "published";
    return new Date(seminar.schedule.startsAt).getTime() <= Date.now();
  }

  const statusLabel = $derived.by(() => {
    switch (seminar.publicationStatus) {
      case "unscheduled":
        return "일정 미정";
      case "scheduled":
        return "공개 준비";
      case "published":
        return "공개됨";
      case "cancelled":
        return "취소";
    }
  });

  /**
   * 시각을 모르면(`startTime === null`) **날짜만** 보여 준다. 이주된 세미나의
   * 원본에는 날짜만 적혀 있어 자정으로 저장되는데, 그것을 "오전 12:00"으로
   * 그리면 화면이 없던 사실을 말하게 된다.
   */
  function formatScheduleRange(
    startsAt: string,
    endsAt: string | null,
    startTime: string | null,
  ) {
    const start = formatKstSchedule(startsAt, {
      includeTime: startTime !== null,
    });
    if (!endsAt || startTime === null) return start;
    return `${start} – ${formatKstTime(endsAt)}`;
  }
</script>

<article
  id={`seminar-${seminar.id}`}
  class="publication-card"
  data-status={seminar.publicationStatus}
>
  <header class="card-heading">
    <div>
      <p class="p-meta eyebrow">
        세미나{seminar.kind === "regular"
          ? " · 정기"
          : seminar.kind === "irregular"
            ? " · 비정기"
            : ""}
      </p>
      <h3 class="p-record__title">{seminar.title}</h3>
    </div>
    <span
      class="p-tag status-chip"
      class:p-tag--accent={seminar.publicationStatus === "published"}
      class:p-tag--warn={seminar.publicationStatus === "unscheduled"}
      class:p-tag--muted={seminar.publicationStatus === "cancelled"}
      >{statusLabel}</span
    >
  </header>

  <p class="presenters">
    {seminar.speakerLine || "발표자 미지정"}
    <span>· {seminar.duration}</span>
  </p>
  {#if seminar.contacts.length}
    <p class="presenters">
      <span
        >연락처: {#each seminar.contacts as contact, i (i)}{#if i},
          {/if}{contact.name}
          &lt;{contact.email}&gt;{/each}</span
      >
    </p>
  {/if}

  {#if seminar.schedule}
    <dl class="p-dl schedule-sheet">
      <div>
        <dt>일시</dt>
        <dd>
          {formatScheduleRange(
            seminar.schedule.startsAt,
            seminar.schedule.endsAt,
            seminar.schedule.startTime,
          )}
        </dd>
      </div>
      <div>
        <dt>장소</dt>
        <dd>{seminar.schedule.location}</dd>
      </div>
      {#if seminar.schedule.startTime === null}
        <div>
          <dt>시각</dt>
          <dd>기록 없음 — 일정 수정에서 채워 주세요</dd>
        </div>
      {/if}
    </dl>
  {:else}
    <p class="unscheduled-note">
      승인은 완료되었습니다. 발표자와 조율한 일정을 입력해 주세요.
    </p>
  {/if}

  {#if seminar.publicationStatus === "published"}
    <dl class="p-dl linkage">
      <div>
        <dt>활동</dt>
        <dd>{seminar.activityId}</dd>
      </div>
      <div>
        <dt>이벤트</dt>
        <dd>{seminar.eventId}</dd>
      </div>
    </dl>
  {/if}

  <div class="card-actions">
    {#if seminar.canCancel}
      <form
        method="POST"
        action="?/cancelSeminar"
        use:enhance={({ formData, cancel }) => {
          if (
            !confirm(
              `‘${seminar.title}’ 세미나를 취소합니다. 회원과 공개 아카이브에서 사라집니다.`,
            )
          ) {
            cancel();
            return;
          }
          if (hasStartedNow()) {
            if (
              !confirm(
                "이 세미나는 이미 시작된 일정입니다. 출석 기록은 관리자에게만 남습니다. 정말 취소하시겠습니까?",
              )
            ) {
              cancel();
              return;
            }
            // 서버가 이 값을 독립적으로 검사한다 — 대화상자만으로는
            // 보장이 되지 않는다.
            formData.set("acknowledgeStarted", "yes");
          }
          processing = true;
          return async ({ result, update }) => {
            processing = false;
            if (result.type === "success") {
              await update({ reset: false });
              onTransition(result.data as AdminSeminarOperationResult);
            } else {
              onError(cancelFailure(result as { data?: unknown }));
            }
          };
        }}
      >
        <input type="hidden" name="seminarId" value={seminar.id} />
        <button
          class="p-btn p-btn--danger p-btn--sm"
          type="submit"
          disabled={processing}>취소</button
        >
      </form>
    {/if}

    {#if seminar.canReapplyCancel}
      <form
        method="POST"
        action="?/cancelSeminar"
        use:enhance={({ formData, cancel }) => {
          if (
            !confirm(
              "취소 처리를 다시 적용합니다. 남아 있는 출석 이벤트를 취소 상태로 덮습니다.",
            )
          ) {
            cancel();
            return;
          }
          // 이미 시작된 일정이었을 수 있다 — 서버가 확인을 요구하므로 함께 보낸다.
          formData.set("acknowledgeStarted", "yes");
          processing = true;
          return async ({ result, update }) => {
            processing = false;
            if (result.type === "success") {
              await update({ reset: false });
              onTransition(result.data as AdminSeminarOperationResult);
            } else {
              onError(cancelFailure(result as { data?: unknown }));
            }
          };
        }}
      >
        <input type="hidden" name="seminarId" value={seminar.id} />
        <button class="p-btn p-btn--sm" type="submit" disabled={processing}
          >취소 처리 재적용</button
        >
      </form>
    {/if}

    {#if seminar.canSchedule}
      <button
        class="p-btn p-btn--sm"
        type="button"
        onclick={() => onSchedule(seminar)}
      >
        {seminar.schedule ? "일정 수정" : "일정 입력"}
      </button>
    {/if}

    {#if seminar.canResendNotice}
      <form
        method="POST"
        action="?/publishSeminar"
        use:enhance={() => {
          processing = true;
          return async ({ result, update }) => {
            processing = false;
            if (result.type === "success") {
              await update({ reset: false });
              onTransition(result.data as AdminSeminarOperationResult);
            } else {
              onError("공지를 재발송하지 못했습니다.");
            }
          };
        }}
      >
        <input type="hidden" name="seminarId" value={seminar.id} />
        <button class="p-btn p-btn--sm" type="submit" disabled={processing}>
          {processing ? "재발송 중…" : "공지 재발송"}
        </button>
      </form>
    {/if}

    {#if seminar.canPublish}
      <form
        method="POST"
        action="?/publishSeminar"
        use:enhance={() => {
          processing = true;
          return async ({ result, update }) => {
            processing = false;
            if (result.type === "success") {
              await update({ reset: false });
              const payload = result.data as AdminSeminarOperationResult;
              onTransition(payload);
              // 서버는 전 회원 메일 실패를 정직하게 보고한다 — onTransition 뒤에
              // 띄워야 성공 문구로 덮어쓰이지 않는다.
              if ("mailFailed" in payload && payload.mailFailed) {
                onError(
                  "세미나는 공개했지만 전 회원 공지 발송에 실패했습니다. 공지 재발송 버튼으로 다시 보낼 수 있습니다.",
                );
              }
            } else {
              onError("세미나를 공개하지 못했습니다.");
            }
          };
        }}
      >
        <input type="hidden" name="seminarId" value={seminar.id} />
        <button class="p-btn p-btn--primary p-btn--sm" disabled={processing}>
          {processing ? "공개 중…" : "활동·출석 이벤트 공개"}
        </button>
      </form>
    {/if}
  </div>

  {#if seminar.publicationStatus === "published"}
    <p class="mail-note">
      공개된 일정을 수정하면 출석 이벤트와 공개 아카이브가 함께 갱신됩니다.
    </p>
  {:else if seminar.publicationStatus === "scheduled"}
    <p class="mail-note">
      공개할 때 전 회원에게 확정 일정 안내 메일을 보냅니다.
    </p>
  {:else if seminar.publicationStatus === "cancelled"}
    <p class="mail-note">
      취소된 세미나입니다. 회원·공개 화면에서는 사라졌고 출석 기록은 보존됩니다.
    </p>
  {:else if seminar.publicationStatus === "unscheduled"}
    <p class="mail-note">
      일정 저장은 비공개 초안이며, 공개할 때 확정 일정 안내를 보냅니다.
    </p>
  {/if}
</article>

<style>
  .schedule-sheet > div,
  .linkage > div {
    display: contents;
  }
  .publication-card {
    display: grid;
    gap: 12px;
    min-width: 0;
    padding-block: 16px 18px;
    border-top: 1px solid var(--rule-strong);
  }
  .publication-card[data-status="published"],
  .publication-card[data-status="cancelled"] {
    border-top-color: var(--rule);
  }
  .card-heading {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: 12px;
  }
  .eyebrow {
    margin-bottom: 2px;
    font-size: var(--text-xs);
  }
  .presenters {
    margin: 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    line-height: 1.6;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .presenters span {
    color: var(--ink-3);
  }
  .schedule-sheet {
    padding-block: 8px;
    border-block: 1px solid var(--rule-row);
  }
  .schedule-sheet dd {
    font-weight: 500;
  }
  .linkage {
    font-size: var(--text-xs);
  }
  .linkage dd {
    font-family: var(--font-mono);
    color: var(--meta);
  }
  .unscheduled-note,
  .mail-note {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--ink-3);
  }
  .unscheduled-note {
    padding-left: 10px;
    border-left: 2px solid var(--accent);
  }
  .card-actions {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
  }
  .card-actions form {
    margin: 0;
  }
  @media (max-width: 520px) {
    .card-actions,
    .card-actions form,
    .card-actions button {
      width: 100%;
    }
  }
</style>
