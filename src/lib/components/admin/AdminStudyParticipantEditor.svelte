<script lang="ts">
  import { SvelteSet } from "svelte/reactivity";
  import type { AdminStudyRecord } from "$lib/domain/admin-records";
  import {
    attendeeRowKeys,
    studyParticipantRows,
    type DirectoryPicker,
    type StudyParticipantRow,
  } from "$lib/domain/recorded-people";

  /*
   * 관리자 스터디 참가자 편집기 (snumps-webpage/D-000043·057). 선택지는 통합
   * 명부 전원(탈퇴자·옛 회원 포함), 한 사람 한 칸 — 칸과 제출 id 규칙은
   * studyParticipantRows. 주최자 칸은 잠겨 있다: 주최자는 참가자에서 뺄 수
   * 없다(서버도 거부). '출석자에서 채우기'는 연결된 '스터디' 종류 활동의
   * 출석자를 체크만 한다(연결된 회식 제외, D-000137) — 저장은 관리자가 누를 때.
   */

  let {
    record,
    pickers,
  }: { record: AdminStudyRecord; pickers: DirectoryPicker[] } = $props();

  const rows = $derived(
    studyParticipantRows(record, pickers).map((row) => ({
      ...row,
      search: `${row.name}\n${row.department}`.toLocaleLowerCase("ko-KR"),
    })),
  );
  const candidateKeys = $derived(
    attendeeRowKeys(rows, record.attendeeCandidates),
  );

  let open = $state(false);
  let query = $state("");
  const normalizedQuery = $derived(query.trim().toLocaleLowerCase("ko-KR"));
  const checked = new SvelteSet<string>();

  function syncCheckedFromRows() {
    checked.clear();
    for (const r of rows) if (r.organizer || r.saved) checked.add(r.key);
  }

  $effect(() => {
    // Reload after save (or record prop change) resyncs checked state when open.
    const _rows = rows;
    if (open && _rows.length >= 0) syncCheckedFromRows();
  });

  function ontoggle(event: Event) {
    open = (event.currentTarget as HTMLDetailsElement).open;
    if (open) syncCheckedFromRows();
  }

  function fillFromAttendees() {
    for (const key of candidateKeys) checked.add(key);
  }

  const visible = (row: StudyParticipantRow & { search: string }) =>
    row.organizer ||
    row.saved ||
    checked.has(row.key) ||
    !normalizedQuery ||
    row.search.includes(normalizedQuery);
</script>

<details class="participant-editor" {ontoggle}>
  <summary>
    <h3>참가자 편집</h3>
    <span class="p-count">현재 {record.participantIds.length}명</span>
  </summary>
  {#if open}
    <form
      method="POST"
      action="?/setParticipants"
      onsubmit={(event) => {
        if (!confirm("참가자 명단을 체크한 사람으로 저장할까요?"))
          event.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={record.id} />
      <p class="p-hint">
        통합 명부 전원(이전 회원·탈퇴 회원 포함)에서 고릅니다. 종료된 스터디도
        고칠 수 있습니다. 주최자는 뺄 수 없습니다.
      </p>
      <div class="tools">
        <label class="p-control"
          ><span class="p-label">명부 검색</span><input
            class="p-input"
            type="search"
            bind:value={query}
            placeholder="이름 또는 학과"
          /></label
        >
        <button
          class="p-btn"
          type="button"
          disabled={candidateKeys.length === 0}
          onclick={fillFromAttendees}
          >출석자에서 채우기 ({candidateKeys.length}명)</button
        >
      </div>
      {#if record.attendeeCandidates.length === 0}
        <p class="p-hint">
          연결된 스터디 활동의 출석자가 없습니다. 활동 기록 관리에서 스터디를
          연결하면 채울 수 있습니다.
        </p>
      {/if}
      <div class="picker" role="group" aria-label="참가자 선택">
        {#each rows as row (row.key)}
          <label hidden={!visible(row)} class:saved={row.saved}
            ><input
              type="checkbox"
              name="participantIds"
              value={row.value}
              checked={checked.has(row.key)}
              disabled={row.organizer}
              onchange={(event) =>
                event.currentTarget.checked
                  ? checked.add(row.key)
                  : checked.delete(row.key)}
            /><span
              >{row.name}<small
                >{row.organizer
                  ? "주최자"
                  : row.former
                    ? "이전 회원"
                    : row.department}</small
              ></span
            ></label
          >
          {#if row.organizer}<input
              type="hidden"
              name="participantIds"
              value={row.value}
            />{/if}
        {/each}
      </div>
      <div class="actions">
        <span class="p-count">{checked.size}명 선택</span>
        <button class="p-btn p-btn--primary" type="submit">참가자 저장</button>
      </div>
    </form>
  {/if}
</details>

<style>
  .participant-editor {
    padding-block: 4px 16px;
    border-bottom: 1px solid var(--rule);
  }
  summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 36px;
    cursor: pointer;
  }
  h3 {
    display: inline;
    margin: 0;
    font-family: var(--font-serif);
    font-size: 1rem;
    font-weight: 600;
  }
  form {
    display: grid;
    gap: 12px;
    margin-top: 10px;
  }
  .p-hint {
    margin: 0;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 8px 12px;
  }
  .tools label {
    flex: 1 1 14rem;
    min-width: 0;
  }
  .picker {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 12rem), 1fr));
    gap: 0;
    max-height: 22rem;
    overflow-y: auto;
    border-top: 1px solid var(--rule);
    border-bottom: 1px solid var(--rule);
  }
  .picker label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 4px 8px 4px 0;
    border-bottom: 1px solid var(--rule-row);
    font-family: var(--font-sans);
    cursor: pointer;
  }
  .picker label[hidden] {
    display: none;
  }
  .picker label.saved span {
    font-weight: 600;
  }
  .picker input {
    width: 18px;
    height: 18px;
    margin: 0;
    accent-color: var(--accent);
  }
  .picker span {
    display: grid;
    font-size: 0.875rem;
    line-height: 1.4;
    color: var(--ink);
  }
  .picker small {
    font-size: var(--text-xs);
    font-weight: 400;
    color: var(--meta);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  @media (max-width: 520px) {
    .tools,
    .actions {
      align-items: stretch;
      flex-direction: column;
    }
    .tools button,
    .actions button {
      width: 100%;
    }
  }
</style>
