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
  import { formatKstSchedule } from "$lib/domain/date-format";

  let { data } = $props();
  const sessions = $derived(data.sessions);
  const selectedSession = $derived(
    sessions.find((s) => s.eventId === page.url.searchParams.get("event")) ??
      sessions[sessions.length - 1] ??
      null,
  );
  const attendees = $derived(
    selectedSession
      ? data.participants.map((member) => ({
          ...member,
          attended: selectedSession.attendeeIds.includes(member.id),
        }))
      : [],
  );
  const selectedIds = new SvelteSet(
    untrack(() =>
      attendees.filter((member) => member.attended).map((member) => member.id),
    ),
  );
  let syncedEventId = $state(untrack(() => selectedSession?.eventId ?? null));
  let processing = $state(false);
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );

  const selectedCount = $derived(selectedIds.size);
  const allSelected = $derived(
    attendees.length > 0 && selectedIds.size === attendees.length,
  );

  $effect(() => {
    const eventId = selectedSession?.eventId ?? null;
    if (eventId === syncedEventId) return;
    syncedEventId = eventId;
    replaceSelected(
      attendees.filter((member) => member.attended).map((member) => member.id),
    );
    notice = null;
  });

  function replaceSelected(memberIds: Iterable<string>) {
    selectedIds.clear();
    for (const memberId of memberIds) selectedIds.add(memberId);
  }

  function setSelected(memberId: string, checked: boolean) {
    if (checked) selectedIds.add(memberId);
    else selectedIds.delete(memberId);
  }

  function toggleAll() {
    if (allSelected) selectedIds.clear();
    else replaceSelected(attendees.map((member) => member.id));
  }

  const formatDate = (value: string) =>
    formatKstSchedule(value, { includeYear: true });

  function sessionStatusLabel(status: string) {
    return (
      { active: "출석 진행", expired: "종료", cancelled: "취소" }[status] ??
      status
    );
  }

  function switchSession(eventId: string) {
    const next = new URL(page.url);
    next.searchParams.set("event", eventId);
    goto(`${next.pathname}${next.search}`);
  }
</script>

<svelte:head>
  <title
    >{selectedSession ? `${selectedSession.title} 출석부` : "출석부"} · {data.studyTitle}</title
  >
</svelte:head>

<MemberPage
  title={selectedSession
    ? `${data.studyTitle} · ${selectedSession.title}`
    : data.studyTitle}
  meta="스터디 · 회차별 출석부"
>
  {#snippet actions()}
    <a href={`/study/${data.studyId}/manage`} class="p-btn">관리 허브</a>
  {/snippet}

  <div class="attendance-toolbar">
    <label class="p-label" for="session-selector">회차 선택</label>
    <select
      class="p-select"
      id="session-selector"
      value={selectedSession?.eventId}
      onchange={(event) => switchSession(event.currentTarget.value)}
    >
      {#each sessions as session (session.eventId)}
        <option value={session.eventId}>
          {session.title} · {formatDate(session.date)}
        </option>
      {/each}
    </select>
  </div>

  {#if selectedSession}
    <dl class="session-index">
      <div>
        <dt>회차</dt>
        <dd class="p-mono">{selectedSession.sessionNo ?? "-"}</dd>
      </div>
      <div>
        <dt>시작</dt>
        <dd>{formatDate(selectedSession.date)}</dd>
      </div>
      <div>
        <dt>상태</dt>
        <dd>{sessionStatusLabel(selectedSession.status)}</dd>
      </div>
      <div>
        <dt>선택</dt>
        <dd class="p-mono">{selectedCount} / {attendees.length}</dd>
      </div>
    </dl>

    <Notice title="회차별 출석부" class="merge-note">
      이 화면에서 관리하는 참여자만 갱신하며, 다른 출석 경로에서 기록된 관리
      범위 밖의 값은 보존합니다.
    </Notice>

    {#if notice}
      <Notice
        tone={notice.tone === "error" ? "error" : "success"}
        role="status"
        class="attendance-notice"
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

    <form
      method="POST"
      action="?/saveAttendance"
      use:enhance={() => {
        processing = true;
        notice = null;
        return async ({ result, update }) => {
          processing = false;
          if (result.type === "success") {
            await update();
            const savedIds = attendees
              .filter((member) => member.attended)
              .map((member) => member.id);
            replaceSelected(savedIds);
            notice = {
              tone: "success",
              message: `${savedIds.length}명의 참여자 출석을 저장했습니다. 관리 범위 밖의 기존 출석은 보존했습니다.`,
            };
            return;
          }
          const payload =
            "data" in result
              ? (result.data as { error?: string; message?: string })
              : null;
          notice = {
            tone: "error",
            message:
              payload?.message ??
              payload?.error ??
              "출석을 저장하지 못했습니다.",
          };
        };
      }}
    >
      <input type="hidden" name="eventId" value={selectedSession.eventId} />

      <div class="p-section__head register-heading">
        <SectionHeading number="§1" size="md">참여자 명부</SectionHeading>
        <button type="button" class="p-btn p-btn--sm" onclick={toggleAll}>
          {allSelected ? "전체 해제" : "전체 선택"}
        </button>
      </div>

      <ul class="attendance-list">
        {#each attendees as member, index (member.id)}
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
              <span class="checkin-source">
                {member.attended ? "기존 체크인" : "미체크인"}
              </span>
            </label>
          </li>
        {/each}
      </ul>

      <div class="register-actions">
        <div class="share-link">
          <span class="p-label">참여자용 출석 링크</span>
          <code>{selectedSession.attendPath}</code>
          <CopyButton
            text={`${page.url.origin}${selectedSession.attendPath}`}
            title="출석 링크 복사"
          />
        </div>
        <button
          class="p-btn p-btn--primary"
          disabled={attendees.length === 0 || processing}
        >
          {processing ? "저장 중…" : `${selectedCount}명 출석 저장`}
        </button>
      </div>
    </form>
  {:else}
    <p class="p-empty">아직 생성된 회차가 없습니다.</p>
  {/if}
</MemberPage>

<style>
  .attendance-toolbar {
    max-width: 32rem;
    margin-bottom: 20px;
  }

  .session-index {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 32px;
    margin: 0 0 20px;
    padding: 12px 0;
    border-top: 1px solid var(--rule);
    border-bottom: 1px solid var(--rule);
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }

  .session-index dt {
    font-size: var(--text-xs);
    color: var(--meta);
  }

  .session-index dd {
    margin: 2px 0 0;
    color: var(--ink);
  }

  :global(.merge-note) {
    margin-bottom: 20px !important;
  }

  :global(.attendance-notice) {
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

  .member-department,
  .checkin-source {
    font-size: var(--text-sm);
    color: var(--ink-3);
  }

  .checkin-source {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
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
    max-width: calc(100% - 52px);
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--ink-2);
    text-overflow: ellipsis;
    white-space: nowrap;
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
