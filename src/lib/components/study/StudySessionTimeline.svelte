<script lang="ts">
  import { enhance } from "$app/forms";
  import { page } from "$app/state";
  import CopyButton from "$lib/components/CopyButton.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import {
    formatKstLocalInput,
    formatKstSchedule,
  } from "$lib/domain/date-format";
  import StudySessionCorrectionDialog from "./StudySessionCorrectionDialog.svelte";
  import type { StudySession } from "./StudySessionCorrectionDialog.svelte";

  interface Props {
    studyId: string;
    sessions: StudySession[];
    /** False on a closed study (#4/#20): no new, corrected or cancelled
     * session. Its attendance sheet stays open. */
    canEdit: boolean;
    onNotice: (message: string) => void;
    onError: (message: string) => void;
  }

  let { studyId, sessions, canEdit, onNotice, onError }: Props = $props();
  let creating = $state(false);
  let cancellingEventId = $state<string | null>(null);
  let selectedSession = $state<StudySession | null>(null);
  let latestCreatedEventId = $state<string | null>(null);
  const latestCreated = $derived.by(() => {
    const found = sessions.find((s) => s.eventId === latestCreatedEventId);
    return found && found.status !== "cancelled" ? found : null;
  });

  /** "YYYY-MM-DDTHH:mm" of the current instant in KST — the backend's
   * `createSession` reads the `date` field in datetime-local format. */
  const nowKstLocal = () => formatKstLocalInput();
  const formatDate = (value: string) => formatKstSchedule(value);

  function statusLabel(status: StudySession["status"]) {
    return (
      { active: "출석 진행", expired: "종료", cancelled: "취소" }[
        status as "active" | "expired" | "cancelled"
      ] ?? status
    );
  }

  function failureMessage(
    result: import("@sveltejs/kit").ActionResult,
    fallback: string,
  ) {
    const data =
      "data" in result
        ? (result.data as {
            error?: string;
            message?: string;
            issues?: Record<string, string>;
          })
        : null;
    const issue = Object.values(data?.issues ?? {})[0];
    return issue ?? data?.message ?? data?.error ?? fallback;
  }
</script>

<section class="p-section session-panel" aria-labelledby="sessions-heading">
  <div class="p-section__head">
    <SectionHeading number="§2" id="sessions-heading"
      >회차와 출석</SectionHeading
    >
    <Tag>{sessions.length}회</Tag>
  </div>

  <div class="creation-sheet">
    <div>
      <strong>모임을 시작할 때 새 회차를 만드세요.</strong>
      <p>
        번호와 시작 시각은 서버가 채우고, 출석 링크가 즉시 열립니다. 입력할 값은
        없습니다.
      </p>
    </div>
    <form
      method="POST"
      action="?/createSession"
      use:enhance={({ formData }) => {
        creating = true;
        formData.set("date", nowKstLocal()); // submit-time now, not render-time
        return async ({ result, update }) => {
          creating = false;
          if (result.type === "success") {
            await update();
            const newest =
              [...sessions]
                .filter((s) => s.status !== "cancelled")
                .sort((a, b) => (b.sessionNo ?? 0) - (a.sessionNo ?? 0))[0] ??
              null;
            latestCreatedEventId = newest?.eventId ?? null;
            if (newest)
              onNotice(`${newest.title}를 만들고 출석 체크를 열었습니다.`);
          } else {
            onError(failureMessage(result, "새 회차를 만들지 못했습니다."));
          }
        };
      }}
    >
      <input type="hidden" name="date" value={nowKstLocal()} />
      <button class="p-btn p-btn--primary" disabled={!canEdit || creating}>
        {creating ? "회차 생성 중…" : "새 회차 만들기"}
      </button>
    </form>
  </div>

  {#if latestCreated}
    <Notice tone="success" role="status" class="created-sheet">
      <div class="created-body">
        <div>
          <strong>{latestCreated.title} 출석 링크가 열렸습니다.</strong>
          <span>{formatDate(latestCreated.date)} · 출석 진행 중</span>
        </div>
        <div class="created-actions">
          <CopyButton
            text={`${page.url.origin}${latestCreated.attendPath}`}
            title="출석 링크 복사"
          />
          <a
            class="p-btn p-btn--sm p-btn--primary"
            href={`/study/${studyId}/attendance?event=${latestCreated.eventId}`}
            >출석부 열기</a
          >
        </div>
      </div>
    </Notice>
  {/if}

  <ol class="p-items session-timeline">
    {#each sessions as session (session.eventId)}
      <li class="p-item session-entry" data-status={session.status}>
        <div class="session-number" aria-hidden="true">
          {String(session.sessionNo ?? 0).padStart(2, "0")}
        </div>
        <div class="p-item__body">
          <p class="p-item__meta">{formatDate(session.date)} · KST</p>
          <h3 class="p-item__title session-title">{session.title}</h3>
          <dl class="session-dl">
            <dt>출석</dt>
            <dd>{session.attendanceCount}명</dd>
            <dt>Event</dt>
            <dd class="p-mono event-id">{session.eventId}</dd>
          </dl>
        </div>
        <div class="p-item__actions session-actions">
          <Tag
            tone={session.status === "active"
              ? "accent"
              : session.status === "cancelled"
                ? "muted"
                : "neutral"}>{statusLabel(session.status)}</Tag
          >
          {#if session.status !== "cancelled"}
            <CopyButton
              text={`${page.url.origin}${session.attendPath}`}
              title={`${session.title} 출석 링크 복사`}
            />
            <a
              class="p-btn p-btn--sm"
              href={`/study/${studyId}/attendance?event=${session.eventId}`}
              >출석부</a
            >
          {/if}
          {#if canEdit && session.status !== "cancelled"}
            <button
              class="p-btn p-btn--sm"
              onclick={() => (selectedSession = session)}>정정</button
            >
          {/if}
          {#if canEdit && session.status !== "cancelled"}
            <form
              method="POST"
              action="?/cancelSession"
              use:enhance={() => {
                cancellingEventId = session.eventId;
                return async ({ result, update }) => {
                  cancellingEventId = null;
                  if (result.type === "success") {
                    await update();
                    onNotice(
                      "회차를 취소했습니다. 취소한 회차는 다시 열리지 않습니다.",
                    );
                  } else {
                    onError(
                      failureMessage(result, "회차를 취소하지 못했습니다."),
                    );
                  }
                };
              }}
            >
              <input type="hidden" name="eventId" value={session.eventId} />
              <button
                class="p-btn p-btn--sm p-btn--danger"
                disabled={cancellingEventId === session.eventId}
                onclick={(event) => {
                  if (
                    !confirm(
                      `${session.title}를 취소하시겠습니까? 취소한 회차는 다시 열 수 없습니다.`,
                    )
                  ) {
                    event.preventDefault();
                  }
                }}>취소</button
              >
            </form>
          {/if}
        </div>
      </li>
    {:else}
      <li class="p-empty">아직 생성된 회차가 없습니다.</li>
    {/each}
  </ol>
</section>

{#if selectedSession}
  {#key selectedSession.eventId}
    <StudySessionCorrectionDialog
      session={selectedSession}
      onSaved={() => {
        selectedSession = null;
        onNotice("회차 정보를 정정했습니다.");
      }}
      onClose={() => (selectedSession = null)}
    />
  {/key}
{/if}

<style>
  .creation-sheet {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 20px;
    margin-bottom: 16px;
    padding: 16px 0;
    border-top: 1px solid var(--rule);
    border-bottom: 1px solid var(--rule);
    font-family: var(--font-sans);
  }
  .creation-sheet > div {
    flex: 1 1 18rem;
  }
  .creation-sheet strong,
  .created-body strong {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--ink);
  }
  .creation-sheet p,
  .created-body span {
    display: block;
    margin: 4px 0 0;
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--ink-3);
  }
  :global(.created-sheet) {
    margin-bottom: 16px !important;
  }
  .created-body {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
  }
  .created-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .session-entry {
    flex-wrap: nowrap;
    align-items: flex-start;
  }
  .session-number {
    flex: none;
    width: 2.25rem;
    padding-top: 2px;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--section-no);
  }
  .session-title {
    font-size: 1rem;
  }
  .session-entry[data-status="active"] .session-number {
    color: var(--accent);
    font-weight: 600;
  }
  .session-entry[data-status="cancelled"] .p-item__body {
    opacity: 0.6;
  }
  .session-dl {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr) max-content minmax(
        0,
        1fr
      );
    gap: 4px 10px;
    margin: 8px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
  }
  .session-dl dt {
    color: var(--meta);
  }
  .session-dl dd {
    margin: 0;
    min-width: 0;
  }
  .event-id {
    overflow: hidden;
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .session-actions form {
    margin: 0;
  }
  .session-timeline .p-empty {
    border-bottom: 1px solid var(--rule);
  }
  @container (max-width: 559px) {
    .session-entry {
      flex-wrap: wrap;
    }
    .session-entry .p-item__body {
      flex-basis: calc(100% - 3rem);
    }
    .session-actions {
      padding-left: 2.25rem;
    }
    .session-dl {
      grid-template-columns: max-content minmax(0, 1fr);
    }
  }
</style>
