<script lang="ts">
  import { adminActionErrorMessage } from "$lib/domain/admin-dashboard";
  import { enhance } from "$app/forms";
  import type { SubmitFunction } from "@sveltejs/kit";
  import { RECORD_ACTIVITY_TYPES } from "$lib/constants";
  import type { AdminEventItem } from "$lib/domain/admin-dashboard";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  interface Props {
    events: AdminEventItem[];
    onTransition: (
      eventId: string,
      operation: "activated" | "expired" | "updated" | "deleted",
    ) => void;
    onError: (message: string) => void;
  }

  let { events, onTransition, onError }: Props = $props();
  let processingId = $state<string | null>(null);
  let editing = $state<AdminEventItem | null>(null);
  let issues = $state<Record<string, string>>({});

  const statusLabel = {
    draft: "준비",
    active: "진행",
    expired: "종료",
    cancelled: "취소",
  } as const;
  function toLocal(value: string | null) {
    return value?.slice(0, 16) ?? "";
  }

  function submit(
    event: AdminEventItem,
    operation: "activated" | "expired" | "updated" | "deleted",
  ): SubmitFunction {
    return () => {
      processingId = event.id;
      return async ({ result, update }) => {
        processingId = null;
        if (result.type === "success") {
          await update({ reset: false });
          onTransition(event.id, operation);
          if (operation === "updated") editing = null;
        } else {
          const data =
            result.type === "failure"
              ? (result.data as {
                  error?: string;
                  message?: string;
                  issues?: Record<string, string>;
                })
              : null;
          issues = data?.issues ?? {};
          onError(
            adminActionErrorMessage(data, "이벤트를 처리하지 못했습니다."),
          );
        }
      };
    };
  }

  let copiedEventId = $state<string | null>(null);

  async function copyPath(eventId: string, path: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      copiedEventId = eventId;
      setTimeout(() => {
        if (copiedEventId === eventId) copiedEventId = null;
      }, 2000);
    } catch {
      onError("출석 링크 복사에 실패했습니다.");
    }
  }
</script>

<section class="admin-section" aria-labelledby="events-heading">
  <div class="p-section-head">
    <SectionHeading id="events-heading" number="§4">이벤트 운영</SectionHeading>
    <span class="p-count">{events.length}개</span>
  </div>

  <div class="p-table-wrap">
    <div class="p-table-scroll">
      <table class="p-table p-table--stack event-table">
        <thead>
          <tr>
            <th scope="col">상태</th>
            <th scope="col">이벤트</th>
            <th scope="col" class="is-end">대기 출석</th>
            <th scope="col" class="is-end">처리</th>
          </tr>
        </thead>
        <tbody>
          {#each events as event (event.id)}
            <tr>
              <td class="status-cell">
                <span
                  class="p-tag"
                  class:p-tag--accent={event.status === "active"}
                  class:p-tag--muted={event.status === "expired" ||
                    event.status === "cancelled"}
                  >{statusLabel[event.status]}</span
                >
              </td>
              <th scope="row" class="event-cell">
                <strong>{event.title}</strong>
                <small
                  >{event.type} ·
                  <span class="p-mono">{event.activityId}</span></small
                >
                <small class="p-mono"
                  >{new Date(event.startsAt).toLocaleString(
                    "ko-KR",
                  )}{event.endsAt
                    ? ` — ${new Date(event.endsAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`
                    : ""}</small
                >
              </th>
              <td class="is-end is-mono" data-label="대기 출석"
                >{event.pendingAttendanceCount}</td
              >
              <td class="is-end">
                <div class="row-actions">
                  {#if event.status !== "draft"}<button
                      class="p-btn p-btn--sm"
                      onclick={() => copyPath(event.id, event.attendancePath)}
                      >{copiedEventId === event.id ? "복사됨" : "링크"}</button
                    >{/if}
                  {#if event.canActivate}
                    <form
                      method="POST"
                      action="?/activateEvent"
                      use:enhance={submit(event, "activated")}
                    >
                      <input type="hidden" name="id" value={event.id} /><button
                        class="p-btn p-btn--primary p-btn--sm"
                        disabled={processingId !== null}>열기</button
                      >
                    </form>
                  {/if}
                  {#if event.canExpire}
                    <form
                      method="POST"
                      action="?/expireEvent"
                      use:enhance={submit(event, "expired")}
                    >
                      <input type="hidden" name="id" value={event.id} /><button
                        class="p-btn p-btn--sm"
                        disabled={processingId !== null}>종료</button
                      >
                    </form>
                  {/if}
                  <button
                    class="p-btn p-btn--sm"
                    disabled={processingId !== null}
                    onclick={() => {
                      issues = {};
                      editing = event;
                    }}>수정</button
                  >
                  <form
                    method="POST"
                    action="?/deleteEvent"
                    use:enhance={submit(event, "deleted")}
                  >
                    <input type="hidden" name="id" value={event.id} />
                    <button
                      class="p-btn p-btn--danger p-btn--sm"
                      disabled={processingId !== null || !event.canDelete}
                      title={!event.canDelete
                        ? "대기 출석을 먼저 처리해 주세요."
                        : "이벤트 삭제"}>삭제</button
                    >
                  </form>
                </div>
              </td>
            </tr>
          {:else}
            <tr>
              <td class="empty-cell" colspan="4">등록된 이벤트가 없습니다.</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
</section>

{#if editing}
  <div
    class="dialog-backdrop p-overlay"
    role="presentation"
    onclick={(event) =>
      event.currentTarget === event.target && (editing = null)}
  >
    <div
      class="edit-dialog p-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-edit-heading"
    >
      <header class="p-dialog__head">
        <h2 id="event-edit-heading">이벤트 수정</h2>
        <button class="p-btn p-btn--sm" onclick={() => (editing = null)}
          >닫기</button
        >
      </header>
      <form
        method="POST"
        action="?/updateEvent"
        use:enhance={submit(editing, "updated")}
      >
        <input type="hidden" name="id" value={editing.id} />
        <label class="p-control">
          <span class="p-label">제목</span>
          <input
            class="p-input"
            name="title"
            value={editing.title}
            aria-invalid={Boolean(issues.title)}
            aria-describedby={issues.title ? "event-title-error" : undefined}
            required
          />
          {#if issues.title}<small
              id="event-title-error"
              class="p-error field-error">{issues.title}</small
            >{/if}
        </label>
        <label class="p-control"
          ><span class="p-label">활동 종류</span><select
            class="p-select"
            name="type"
            value={editing.type}
            aria-invalid={Boolean(issues.type)}
            >{#each RECORD_ACTIVITY_TYPES as type (type)}<option value={type}
                >{type}</option
              >{/each}</select
          >{#if issues.type}<small class="p-error field-error"
              >{issues.type}</small
            >{/if}</label
        >
        <div class="time-grid">
          <label class="p-control">
            <span class="p-label">시작</span>
            <input
              class="p-input"
              type="datetime-local"
              name="start"
              value={toLocal(editing.startsAt)}
              aria-invalid={Boolean(issues.startsAtLocal)}
              aria-describedby={issues.startsAtLocal
                ? "event-start-error"
                : undefined}
              required
            />
            {#if issues.startsAtLocal}<small
                id="event-start-error"
                class="p-error field-error">{issues.startsAtLocal}</small
              >{/if}
          </label>
          <label class="p-control">
            <span class="p-label">종료 (선택)</span>
            <input
              class="p-input"
              type="datetime-local"
              name="end"
              value={toLocal(editing.endsAt)}
              aria-invalid={Boolean(issues.endsAtLocal)}
              aria-describedby={issues.endsAtLocal
                ? "event-end-error"
                : undefined}
            />
            {#if issues.endsAtLocal}<small
                id="event-end-error"
                class="p-error field-error">{issues.endsAtLocal}</small
              >{/if}
          </label>
        </div>
        <button class="p-btn p-btn--primary" disabled={processingId !== null}
          >수정 저장</button
        >
      </form>
    </div>
  </div>
{/if}

<style>
  .event-cell strong {
    display: block;
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    font-weight: 600;
  }
  .event-cell small {
    display: block;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--meta);
    overflow-wrap: anywhere;
  }
  .event-cell small.p-mono {
    font-family: var(--font-mono);
  }
  .row-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 6px;
  }
  .empty-cell {
    padding: 24px 0 !important;
    color: var(--meta);
    text-align: center;
  }
  .time-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: 14px;
  }
  @container (max-width: 559px) {
    .row-actions {
      justify-content: flex-start;
    }
  }
</style>
