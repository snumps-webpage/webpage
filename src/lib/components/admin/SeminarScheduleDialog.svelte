<script lang="ts">
  import { enhance } from "$app/forms";
  import { untrack } from "svelte";
  import type {
    AdminSeminarItem,
    AdminSeminarOperationResult,
    SeminarScheduleIssues,
  } from "$lib/domain/admin-seminars";

  interface Props {
    seminar: AdminSeminarItem;
    onSaved: (result: AdminSeminarOperationResult) => void;
    onClose: () => void;
  }

  let { seminar, onSaved, onClose }: Props = $props();
  const initialSchedule = untrack(() => seminar.schedule);

  let dialog = $state<HTMLDialogElement>();
  let startsAtLocal = $state(initialSchedule?.startsAt.slice(0, 16) ?? "");
  /**
   * 이 일정의 **시각을 모르는가**. 이주된 세미나의 원본에는 날짜만 있었고,
   * 그 사실을 `startTime: null`로 적어 뒀다. 체크를 유지한 채 저장하면 시각은
   * 다시 null로 남는다 — 장소만 고치러 들어왔다가 자정을 시각으로 굳히는 일이
   * 없도록.
   */
  let timeUnknown = $state(
    initialSchedule !== null && initialSchedule.startTime === null,
  );
  let endsAtLocal = $state(initialSchedule?.endsAt?.slice(0, 16) ?? "");
  let location = $state(initialSchedule?.location ?? "");
  let issues = $state<SeminarScheduleIssues>({});
  let processing = $state(false);

  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });

  function clearIssue(field: keyof SeminarScheduleIssues) {
    if (!issues[field]) return;
    const next = { ...issues };
    delete next[field];
    issues = next;
  }
</script>

<dialog
  bind:this={dialog}
  class="p-dialog schedule-dialog"
  oncancel={(e) => {
    if (processing) e.preventDefault();
  }}
  onclose={() => {
    if (!processing) onClose();
  }}
>
  <form
    method="POST"
    action="?/scheduleSeminar"
    use:enhance={() => {
      processing = true;
      issues = {};

      return async ({ result, update }) => {
        processing = false;

        if (result.type === "success") {
          // 커스텀 콜백이 있으면 SvelteKit은 기본 동작(invalidateAll)을 건너뛴다.
          // 부르지 않으면 저장해도 카드가 그대로라 관리자가 실패로 오인한다.
          await update({ reset: false });
          onSaved(result.data as AdminSeminarOperationResult);
          return;
        }

        if (result.type === "failure") {
          const data = result.data as { issues?: SeminarScheduleIssues };
          issues = data.issues ?? {
            _form: "일정을 저장하지 못했습니다.",
          };
          return;
        }

        issues = { _form: "일정을 저장하지 못했습니다." };
      };
    }}
  >
    <input type="hidden" name="seminarId" value={seminar.id} />

    <header>
      <p class="p-meta">일정 · KST</p>
      <h2>{seminar.schedule ? "세미나 일정 수정" : "세미나 일정 입력"}</h2>
      <p>{seminar.title}</p>
    </header>

    {#if issues._form}
      <p class="p-status p-status--error form-error" role="alert">
        {issues._form}
      </p>
    {/if}

    <div class="p-form-grid schedule-fields">
      <div class="field">
        <label for={`starts-${seminar.id}`} class="p-label"
          >시작 일시 <span class="req">*</span></label
        >
        <label class="p-check time-unknown">
          <input
            type="checkbox"
            name="startTimeUnknown"
            value="yes"
            bind:checked={timeUnknown}
          />
          시각 미정 (날짜만 공개)
        </label>
        <input
          id={`starts-${seminar.id}`}
          class="p-input"
          name="startsAtLocal"
          type="datetime-local"
          bind:value={startsAtLocal}
          oninput={() => clearIssue("startsAtLocal")}
          aria-invalid={!!issues.startsAtLocal}
          aria-describedby={issues.startsAtLocal
            ? "starts-error"
            : "timezone-hint"}
        />
        {#if issues.startsAtLocal}
          <p class="p-error field-error" id="starts-error">
            {issues.startsAtLocal}
          </p>
        {:else}
          <p class="p-hint" id="timezone-hint">
            한국 시간(KST)으로 저장됩니다.
          </p>
        {/if}
      </div>

      <div class="field">
        <label for={`ends-${seminar.id}`} class="p-label">종료 일시</label>
        <input
          id={`ends-${seminar.id}`}
          class="p-input"
          name="endsAtLocal"
          type="datetime-local"
          bind:value={endsAtLocal}
          oninput={() => clearIssue("endsAtLocal")}
          aria-invalid={!!issues.endsAtLocal}
          aria-describedby={issues.endsAtLocal ? "ends-error" : undefined}
        />
        {#if issues.endsAtLocal}
          <p class="p-error field-error" id="ends-error">
            {issues.endsAtLocal}
          </p>
        {/if}
      </div>

      <div class="field p-span-all">
        <label for={`location-${seminar.id}`} class="p-label"
          >장소 <span class="req">*</span></label
        >
        <input
          id={`location-${seminar.id}`}
          class="p-input"
          name="location"
          type="text"
          maxlength="160"
          bind:value={location}
          oninput={() => clearIssue("location")}
          aria-invalid={!!issues.location}
          aria-describedby={issues.location ? "location-error" : undefined}
          placeholder="예: 27동 220호"
        />
        {#if issues.location}
          <p class="p-error field-error" id="location-error">
            {issues.location}
          </p>
        {/if}
      </div>
    </div>

    <aside class="publication-note">
      <strong>저장은 공개가 아닙니다.</strong>
      {#if seminar.publicationStatus === "published"}
        저장하면 회원 페이지와 공개 아카이브의 일정이 함께 갱신됩니다.
      {:else}
        일정 저장 후 ‘활동·출석 이벤트 공개’를 누르면 회원 페이지에 노출되고
        확정 일정 안내 메일을 보냅니다. 저장만으로는 메일을 보내지 않습니다.
      {/if}
    </aside>

    <div class="p-actions dialog-actions">
      <button
        type="button"
        class="p-btn"
        disabled={processing}
        onclick={() => dialog?.close()}>취소</button
      >
      <button class="p-btn p-btn--primary" disabled={processing}>
        {processing ? "저장 중…" : "일정 저장"}
      </button>
    </div>
  </form>
</dialog>

<style>
  .schedule-dialog {
    width: min(100% - 32px, 720px);
    max-height: min(100dvh - 32px, 760px);
    margin: auto;
    overflow: auto;
  }
  header {
    padding-bottom: 14px;
    border-bottom: 2px solid var(--rule-strong);
  }
  h2 {
    margin: 4px 0 0;
    font-family: var(--font-serif);
    font-size: 1.375rem;
    font-weight: 600;
    line-height: 1.35;
  }
  header > p:last-child {
    margin: 6px 0 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--ink-3);
  }
  .form-error {
    margin-top: 0;
  }
  .schedule-fields {
    margin-top: 4px;
  }
  .field {
    min-width: 0;
  }
  .req {
    color: var(--danger-ink);
  }
  .time-unknown {
    margin-bottom: 4px;
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  .publication-note {
    margin-top: 0;
    padding: 12px 16px;
    border: 1px solid var(--rule);
    border-left: 2px solid var(--accent);
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-2);
  }
  .publication-note strong {
    display: block;
    color: var(--ink);
  }
  .dialog-actions {
    margin-top: 4px;
  }
  @media (max-width: 620px) {
    .schedule-dialog {
      padding: 18px;
    }
    .dialog-actions {
      flex-direction: column-reverse;
      align-items: stretch;
    }
  }
</style>
