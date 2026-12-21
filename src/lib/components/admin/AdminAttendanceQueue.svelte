<script lang="ts">
  import { adminActionErrorMessage } from "$lib/domain/admin-dashboard";
  import { enhance } from "$app/forms";
  import type { SubmitFunction } from "@sveltejs/kit";
  import type { AdminAttendanceQueueItem } from "$lib/domain/admin-dashboard";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  interface Props {
    records: AdminAttendanceQueueItem[];
    onResolved: (
      attendanceId: string,
      operation: "approved" | "rejected" | "updated" | "deleted",
    ) => void;
    onError: (message: string) => void;
  }

  let { records, onResolved, onError }: Props = $props();
  let processingId = $state<string | null>(null);
  let editing = $state<AdminAttendanceQueueItem | null>(null);
  let issues = $state<Record<string, string>>({});

  function toLocal(value: string) {
    return value.slice(0, 16);
  }

  function submit(
    record: AdminAttendanceQueueItem,
    operation: "approved" | "rejected" | "updated" | "deleted",
  ): SubmitFunction {
    return () => {
      processingId = record.id;
      return async ({ result, update }) => {
        processingId = null;
        if (result.type === "success") {
          await update({ reset: false });
          onResolved(record.id, operation);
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
            adminActionErrorMessage(data, "출석 요청을 처리하지 못했습니다."),
          );
        }
      };
    };
  }
</script>

<section class="admin-section" aria-labelledby="attendance-heading">
  <div class="p-section-head">
    <SectionHeading id="attendance-heading" number="§3"
      >출석 승인 대기</SectionHeading
    >
    <span class="p-count">{records.length}건</span>
  </div>
  <p class="p-hint policy-note">
    공개 링크 체크인은 승인 후에만 활동 이력과 발표자 명단에 반영됩니다.
  </p>

  <div class="p-table-wrap">
    <div class="p-table-scroll">
      <table class="p-table p-table--stack attendance-table">
        <thead>
          <tr>
            <th scope="col">회원</th>
            <th scope="col">이벤트</th>
            <th scope="col">체크인</th>
            <th scope="col" class="is-end">처리</th>
          </tr>
        </thead>
        <tbody>
          {#each records as record (record.id)}
            <tr>
              <th scope="row" class="member-cell">
                <strong>{record.member.name}</strong>
                <small>{record.member.department} · {record.member.email}</small
                >
              </th>
              <td data-label="이벤트">{record.eventTitle}</td>
              <td data-label="체크인" class="is-mono">
                <time datetime={record.startTime}
                  >{new Date(record.startTime).toLocaleString("ko-KR")}</time
                >
              </td>
              <td class="is-end">
                <div class="row-actions">
                  <form
                    method="POST"
                    action="?/approveAttendance"
                    use:enhance={submit(record, "approved")}
                  >
                    <input
                      type="hidden"
                      name="eventId"
                      value={record.eventId}
                    />
                    <input type="hidden" name="id" value={record.id} />
                    <button
                      class="p-btn p-btn--primary p-btn--sm"
                      disabled={processingId !== null}>승인</button
                    >
                  </form>
                  <form
                    method="POST"
                    action="?/rejectAttendance"
                    use:enhance={submit(record, "rejected")}
                  >
                    <input
                      type="hidden"
                      name="eventId"
                      value={record.eventId}
                    />
                    <input type="hidden" name="id" value={record.id} />
                    <button
                      class="p-btn p-btn--danger p-btn--sm"
                      disabled={processingId !== null}>반려</button
                    >
                  </form>
                  <button
                    class="p-btn p-btn--sm"
                    disabled={processingId !== null}
                    onclick={() => {
                      issues = {};
                      editing = record;
                    }}>시간</button
                  >
                  <form
                    method="POST"
                    action="?/deleteAttendanceRecord"
                    use:enhance={submit(record, "deleted")}
                  >
                    <input
                      type="hidden"
                      name="eventId"
                      value={record.eventId}
                    />
                    <input type="hidden" name="id" value={record.id} />
                    <button
                      class="p-btn p-btn--sm"
                      disabled={processingId !== null}>삭제</button
                    >
                  </form>
                </div>
              </td>
            </tr>
          {:else}
            <tr>
              <td class="empty-cell" colspan="4"
                >승인을 기다리는 출석이 없습니다.</td
              >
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
      aria-labelledby="attendance-edit-heading"
    >
      <header class="p-dialog__head">
        <h2 id="attendance-edit-heading">출석 시간 수정</h2>
        <button class="p-btn p-btn--sm" onclick={() => (editing = null)}
          >닫기</button
        >
      </header>
      <p class="p-meta">{editing.member.name} · {editing.eventTitle}</p>
      <form
        method="POST"
        action="?/updateAttendanceTime"
        use:enhance={submit(editing, "updated")}
      >
        <input type="hidden" name="eventId" value={editing.eventId} />
        <input type="hidden" name="id" value={editing.id} />
        <label class="p-control">
          <span class="p-label">시작</span>
          <input
            class="p-input"
            type="datetime-local"
            name="startTime"
            value={toLocal(editing.startTime)}
            aria-invalid={Boolean(issues.startTimeLocal)}
            aria-describedby={issues.startTimeLocal
              ? "attendance-start-error"
              : undefined}
            required
          />
          {#if issues.startTimeLocal}<small
              id="attendance-start-error"
              class="p-error field-error">{issues.startTimeLocal}</small
            >{/if}
        </label>
        <label class="p-control">
          <span class="p-label">종료</span>
          <input
            class="p-input"
            type="datetime-local"
            name="endTime"
            value={toLocal(editing.endTime)}
            aria-invalid={Boolean(issues.endTimeLocal)}
            aria-describedby={issues.endTimeLocal
              ? "attendance-end-error"
              : undefined}
            required
          />
          {#if issues.endTimeLocal}<small
              id="attendance-end-error"
              class="p-error field-error">{issues.endTimeLocal}</small
            >{/if}
        </label>
        <button class="p-btn p-btn--primary" disabled={processingId !== null}
          >수정 저장</button
        >
      </form>
    </div>
  </div>
{/if}

<style>
  .policy-note {
    margin: 0 0 14px;
  }
  .member-cell strong {
    display: block;
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    font-weight: 600;
  }
  .member-cell small {
    display: block;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--meta);
    overflow-wrap: anywhere;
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
  @container (max-width: 559px) {
    .row-actions {
      justify-content: flex-start;
    }
  }
</style>
