<script lang="ts">
  import { enhance } from "$app/forms";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import CopyButton from "$lib/components/CopyButton.svelte";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import { formatKstSchedule } from "$lib/domain/date-format";
  import type { PresenterAttendanceOperationResult } from "$lib/domain/attendance";

  let { data } = $props();

  function buildManagement(
    seminars: typeof data.managedSeminars,
    requestedEventId: string | null,
  ) {
    if (seminars.length === 0) return null;
    const selectedEvent =
      seminars.find((seminar) => seminar.id === requestedEventId) ??
      seminars[0];
    return {
      events: seminars,
      selectedEvent,
      applicants: selectedEvent.applicants,
      nonApplicantAttendanceCount: selectedEvent.nonApplicantAttendanceCount,
    };
  }

  const initialManagement = untrack(() =>
    buildManagement(data.managedSeminars, page.url.searchParams.get("event")),
  );
  let management = $derived(
    buildManagement(data.managedSeminars, page.url.searchParams.get("event")),
  );
  const selectedIds = new SvelteSet(
    initialManagement?.applicants
      .filter((member) => member.checked)
      .map((member) => member.id) ?? [],
  );
  const savedApplicantIds = new SvelteSet(selectedIds);
  let selectedEventId = $state(initialManagement?.selectedEvent.id ?? "");
  let processing = $state(false);
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );
  let stickyNotice = $state(false);

  const selectedCount = $derived(selectedIds.size);
  const allSelected = $derived(
    !!management &&
      management.applicants.length > 0 &&
      selectedIds.size === management.applicants.length,
  );

  $effect(() => {
    if (!management || management.selectedEvent.id === selectedEventId) return;
    selectedEventId = management.selectedEvent.id;
    // 이 효과는 "다른 세미나를 골랐으니 이전 알림은 낡았다"를 위한 것이다.
    // 취소는 목록에서 세미나를 빼면서 선택도 바꾸므로, 방금 띄운 취소 알림이
    // 여기서 지워진다 — 한 번은 넘긴다.
    const keep = stickyNotice;
    stickyNotice = false;
    replaceSelected(
      management.applicants
        .filter((member) => member.checked)
        .map((member) => member.id),
    );
    replaceSaved(
      management.applicants
        .filter((member) => member.checked)
        .map((member) => member.id),
    );
    if (!keep) notice = null;
  });

  function replaceSelected(memberIds: Iterable<string>) {
    selectedIds.clear();
    for (const memberId of memberIds) selectedIds.add(memberId);
  }

  function replaceSaved(memberIds: Iterable<string>) {
    savedApplicantIds.clear();
    for (const memberId of memberIds) savedApplicantIds.add(memberId);
  }

  function setSelected(memberId: string, checked: boolean) {
    if (checked) selectedIds.add(memberId);
    else selectedIds.delete(memberId);
  }

  function toggleAll() {
    if (!management) return;
    if (allSelected) selectedIds.clear();
    else replaceSelected(management.applicants.map((member) => member.id));
  }

  function switchEvent(eventId: string) {
    const next = new URL(page.url);
    next.searchParams.set("event", eventId);
    goto(`${next.pathname}${next.search}`);
  }

  const formatDate = (value: string) =>
    formatKstSchedule(value, { includeYear: true });

  function statusLabel(status: string) {
    return (
      {
        draft: "공개 전",
        active: "출석 진행",
        expired: "종료",
        cancelled: "취소",
      }[status] ?? status
    );
  }

  function attendanceSourceLabel(member: {
    id: string;
    checkedInAt: string | null;
  }) {
    if (member.checkedInAt && savedApplicantIds.has(member.id))
      return "링크 체크인";
    if (member.checkedInAt) return "승인 대기";
    if (savedApplicantIds.has(member.id)) return "수동 확인";
    if (selectedIds.has(member.id)) return "수동 선택";
    return "미확인";
  }
</script>

<svelte:head>
  <title>발표자 출석 관리 · SNUMPS</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<MemberPage title="세미나 출석 관리" meta="발표자 · 신청자 출석부">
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

  {#if !management}
    <section class="empty-sheet" aria-labelledby="empty-heading">
      <h2 id="empty-heading">발표자로 배정된 공개 세미나가 없습니다.</h2>
      <p>
        세미나가 승인·일정 공개된 뒤 본인이 발표자로 등록되면 이곳에서 신청자
        출석과 공유 링크를 관리할 수 있습니다.
      </p>
      <div class="empty-actions">
        <a class="p-btn p-btn--primary" href="/seminar/apply">세미나 신청</a>
        <a class="p-btn" href="/">대시보드</a>
      </div>
    </section>
  {:else}
    <div class="event-toolbar">
      <label class="p-label" for="event-selector">관리할 세미나</label>
      <select
        class="p-select"
        id="event-selector"
        value={management.selectedEvent.id}
        onchange={(event) => switchEvent(event.currentTarget.value)}
      >
        {#each management.events as event (event.id)}
          <option value={event.id}
            >{event.title} · {statusLabel(event.status)}</option
          >
        {/each}
      </select>
    </div>

    <section class="event-index" aria-label="선택한 세미나">
      <p class="p-item__title event-title">{management.selectedEvent.title}</p>
      <dl class="event-facts">
        <div>
          <dt>일시</dt>
          <dd>{formatDate(management.selectedEvent.date)}</dd>
        </div>
        <div>
          <dt>상태</dt>
          <dd>
            <Tag
              tone={management.selectedEvent.status === "active"
                ? "accent"
                : management.selectedEvent.status === "cancelled"
                  ? "muted"
                  : "neutral"}
              >{statusLabel(management.selectedEvent.status)}</Tag
            >
          </dd>
        </div>
        <div>
          <dt>선택</dt>
          <dd class="p-mono">
            {selectedCount} / {management.applicants.length}
          </dd>
        </div>
      </dl>
      {#if management.selectedEvent.canCancel && management.selectedEvent.seminarId}
        <form
          method="POST"
          action="?/cancelSeminar"
          use:enhance={() => {
            processing = true;
            notice = null;
            return async ({ result, update }) => {
              processing = false;
              if (result.type === "success") {
                await update({ reset: false });
                stickyNotice = true;
                notice = {
                  tone: "success",
                  message:
                    "세미나를 취소했습니다. 신청자와 공개 아카이브에서 사라집니다.",
                };
                return;
              }
              const payload =
                "data" in result
                  ? (result.data as { error?: string } | undefined)
                  : undefined;
              notice = {
                tone: "error",
                message:
                  payload?.error === "FORBIDDEN"
                    ? "이미 시작된 세미나이거나 취소 권한이 없습니다."
                    : "세미나를 취소하지 못했습니다.",
              };
            };
          }}
        >
          <input
            type="hidden"
            name="seminarId"
            value={management.selectedEvent.seminarId}
          />
          <button
            type="submit"
            class="p-btn p-btn--sm p-btn--danger"
            disabled={processing}
            onclick={(event) => {
              if (
                !confirm(
                  `‘${management.selectedEvent.title}’ 세미나를 취소합니다. 신청자와 공개 아카이브에서 사라지며 되돌릴 수 없습니다.`,
                )
              ) {
                event.preventDefault();
              }
            }}>세미나 취소</button
          >
        </form>
      {/if}
    </section>

    {#if management.selectedEvent.seminarId && !management.selectedEvent.canCancel}
      <p class="p-hint cancel-note">
        이미 시작된 세미나는 개설자가 취소할 수 없습니다. 취소가 필요하면
        운영진에게 요청해 주세요.
      </p>
    {/if}

    <Notice title="병합 저장" class="merge-note">
      신청자 명부만 수정합니다. 공유 링크 등 다른 경로로 출석한 {management.nonApplicantAttendanceCount}명의
      기록은 저장 후에도 보존됩니다.
    </Notice>

    <form
      method="POST"
      action="?/saveAttendance"
      use:enhance={() => {
        const submittedEventId = management.selectedEvent.id;
        processing = true;
        notice = null;
        return async ({ result }) => {
          processing = false;
          if (result.type === "success") {
            const payload = result.data as PresenterAttendanceOperationResult;
            if (
              payload.eventId !== submittedEventId ||
              management?.selectedEvent.id !== submittedEventId
            )
              return;
            replaceSelected(payload.applicantAttendeeIds);
            replaceSaved(payload.applicantAttendeeIds);
            notice = {
              tone: "success",
              message: `신청자 ${payload.applicantAttendeeIds.length}명을 출석 처리했습니다. 전체 출석 기록은 ${payload.totalAttendanceCount}명입니다.`,
            };
            return;
          }
          const payload =
            "data" in result ? (result.data as { error?: string }) : null;
          notice = {
            tone: "error",
            message:
              payload?.error === "FORBIDDEN"
                ? "이 세미나의 출석을 수정할 권한이 없습니다."
                : "출석을 저장하지 못했습니다.",
          };
        };
      }}
    >
      <input type="hidden" name="eventId" value={management.selectedEvent.id} />
      <div class="p-section__head register-heading">
        <SectionHeading number="§1" size="md">신청자 명부</SectionHeading>
        <button type="button" class="p-btn p-btn--sm" onclick={toggleAll}>
          {allSelected ? "전체 해제" : "전체 선택"}
        </button>
      </div>

      <ul class="attendance-list">
        {#each management.applicants as member, index (member.id)}
          <li>
            <label
              class="attendance-row"
              class:checked={selectedIds.has(member.id)}
            >
              <span class="row-index">{String(index + 1).padStart(2, "0")}</span
              >
              <input
                type="checkbox"
                name="attendeeIds"
                value={member.id}
                checked={selectedIds.has(member.id)}
                onchange={(event) =>
                  setSelected(member.id, event.currentTarget.checked)}
              />
              <span class="member-name">{member.name}</span>
              <span class="member-department">{member.department}</span>
              <span class="checkin-source">{attendanceSourceLabel(member)}</span
              >
            </label>
          </li>
        {:else}
          <li class="p-empty empty-row">신청자가 없습니다.</li>
        {/each}
      </ul>

      <div class="register-actions">
        <div class="share-link">
          <span class="p-label">참여자용 출석 링크</span>
          <code>{management.selectedEvent.attendPath}</code>
          <div class="share-actions">
            <CopyButton
              text={`${page.url.origin}${management.selectedEvent.attendPath}`}
              title="출석 링크 복사"
            />
            <a
              class="p-btn p-btn--sm"
              href={management.selectedEvent.attendPath}
              target="_blank">열기</a
            >
          </div>
        </div>
        <button class="p-btn p-btn--primary" disabled={processing}>
          {processing ? "저장 중…" : `${selectedCount}명 출석 저장`}
        </button>
      </div>
    </form>
  {/if}
</MemberPage>

<style>
  :global(.manage-notice) {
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

  .empty-sheet {
    max-width: 40rem;
  }

  .empty-sheet h2 {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 1.25rem;
    font-weight: 600;
    line-height: 1.5;
  }

  .empty-sheet p {
    margin: 10px 0 0;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    line-height: 1.7;
    color: var(--ink-2);
  }

  .empty-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 20px;
  }

  .event-toolbar {
    max-width: 32rem;
    margin-bottom: 20px;
  }

  .event-index {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px 24px;
    padding: 16px 0;
    border-top: 1px solid var(--rule);
    border-bottom: 1px solid var(--rule);
  }

  .event-title {
    flex-basis: 100%;
  }

  .event-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 32px;
    margin: 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }

  .event-facts dt {
    font-size: var(--text-xs);
    color: var(--meta);
  }

  .event-facts dd {
    margin: 2px 0 0;
    color: var(--ink);
  }

  .event-index form {
    margin: 0;
  }

  .cancel-note {
    margin-top: 10px;
  }

  :global(.merge-note) {
    margin: 20px 0 28px !important;
  }

  .register-heading {
    margin-bottom: 10px;
  }

  .attendance-list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
  }

  .attendance-list li + li {
    border-top: 1px solid var(--rule-row);
  }

  .attendance-row {
    display: grid;
    grid-template-columns: 2rem 18px minmax(0, 1fr) minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    min-height: 52px;
    padding: 6px 0;
    font-family: var(--font-sans);
    cursor: pointer;
  }

  .attendance-row.checked {
    box-shadow: inset 2px 0 0 var(--accent);
  }

  .attendance-row input {
    width: 18px;
    height: 18px;
    min-height: 0;
    margin: 0;
    accent-color: var(--accent);
  }

  .row-index {
    padding-left: 8px;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--section-no);
  }

  .member-name {
    font-family: var(--font-serif);
    font-weight: 600;
    color: var(--ink);
  }

  .member-department {
    font-size: var(--text-sm);
    color: var(--ink-3);
  }

  .checkin-source {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--ink-3);
  }

  .empty-row {
    text-align: center;
  }

  .register-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: 16px;
    margin-top: 20px;
  }

  .share-link {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    min-width: 0;
    max-width: 100%;
  }

  .share-link .p-label {
    flex-basis: 100%;
    margin: 0;
  }

  code {
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--ink-2);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .share-actions {
    display: flex;
    gap: 8px;
  }

  @media (max-width: 599px) {
    .attendance-row {
      grid-template-columns: 1.75rem 18px minmax(0, 1fr) auto;
      row-gap: 0;
    }

    .member-department {
      grid-column: 3 / -1;
      grid-row: 2;
    }

    .checkin-source {
      grid-column: 4;
      grid-row: 1;
    }

    .register-actions > button {
      flex: 1 1 100%;
    }
  }
</style>
