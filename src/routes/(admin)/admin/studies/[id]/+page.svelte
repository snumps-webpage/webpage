<script lang="ts">
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import AdminStudyParticipantEditor from "$lib/components/admin/AdminStudyParticipantEditor.svelte";
  import { organizerChoices } from "$lib/domain/recorded-people";
  import { isStudyClosed, STUDY_STATUS_LABELS } from "$lib/domain/studies";
  let { data, form } = $props();
  const choices = $derived(
    organizerChoices(
      isStudyClosed(data.record.status),
      data.record.organizerIds,
      data.members,
      data.pickers,
    ),
  );
  const messages: Record<string, string> = {
    sessionCreated: "회차를 추가했습니다.",
    sessionUpdated: "회차를 수정했습니다.",
    sessionCancelled: "회차를 취소했습니다.",
    attendanceSaved: "출석을 저장했습니다.",
    studyParticipantsSet: "참가자를 저장했습니다.",
    studyOrganizerSet: "주최자를 변경했습니다.",
  };
  const labels: Record<string, string> = {
    active: "출석 진행",
    expired: "종료",
    cancelled: "취소",
  };
</script>

<svelte:head
  ><title>{data.record.title} · 관리자 스터디 관리</title></svelte:head
>
<article class="study-management">
  <PageHead
    title={data.record.title}
    meta="관리 · 스터디 · {data.record.term} · {STUDY_STATUS_LABELS[
      data.record.status
    ]}"
  >
    {#snippet lead()}
      <p>
        {data.record.term} · {STUDY_STATUS_LABELS[data.record.status]} · 참가자 {data
          .record.participantIds.length}명 · 회차 {data.sessions.length}개
      </p>
    {/snippet}
    {#snippet actions()}
      <a class="p-btn" href="/admin/studies">← 스터디 목록</a>
    {/snippet}
  </PageHead>

  <div class="p-body p-sections">
    {#if form?.success || form?.error}
      <div class="results">
        {#if form?.success}<p class="p-status p-status--success" role="status">
            {messages[
              typeof form.operation === "string" ? form.operation : ""
            ] ?? "저장했습니다."}
          </p>{/if}
        {#if form?.error}<div class="p-status p-status--error" role="alert">
            <p>
              {form.message ??
                "저장하지 않았습니다. 입력값과 대상 회차를 확인해 주세요."}
            </p>
            {#if form.issues}<ul>
                {#each Object.entries(form.issues) as [field, issue] (field)}<li
                  >
                    {issue}
                  </li>{/each}
              </ul>{/if}
          </div>{/if}
      </div>
    {/if}

    <section aria-labelledby="organizer-heading">
      <div class="p-section-head">
        <SectionHeading number="§1" id="organizer-heading"
          >주최자</SectionHeading
        >
      </div>
      <p class="body-note">{data.record.organizerNames.join(", ")}</p>
      <form
        method="POST"
        action="?/setOrganizer"
        class="inline-form"
        onsubmit={(e) => {
          if (!confirm("주최자를 변경하고 대기 중인 양도를 취소할까요?"))
            e.preventDefault();
        }}
      >
        <label class="p-control grow"
          ><span class="p-label">새 주최자</span><select
            class="p-select"
            name="organizerId"
            >{#each choices as choice (choice.value)}<option
                value={choice.value}
                selected={choice.selected}>{choice.label}</option
              >{/each}</select
          ></label
        >
        <button class="p-btn" type="submit">주최자 변경</button>
      </form>
      <div class="participants">
        <AdminStudyParticipantEditor
          record={data.record}
          pickers={data.pickers}
        />
      </div>
    </section>

    <section aria-labelledby="create-heading">
      <div class="p-section-head">
        <SectionHeading number="§2" id="create-heading"
          >새 회차 추가</SectionHeading
        >
      </div>
      <p class="p-hint body-note">
        종료·취소된 스터디도 회차를 관리할 수 있습니다. 스터디 상태는 바뀌지
        않습니다.
      </p>
      <form method="POST" action="?/createSession" class="inline-form">
        <label class="p-control grow"
          ><span class="p-label">회차 제목 · 생략 시 자동 지정</span><input
            class="p-input"
            name="title"
            maxlength="120"
          /></label
        >
        <label class="p-control"
          ><span class="p-label">시작 일시 · 한국 시간</span><input
            class="p-input"
            name="date"
            type="datetime-local"
            required
          /></label
        >
        <button class="p-btn p-btn--primary" type="submit">회차 추가</button>
      </form>
    </section>

    <section aria-labelledby="sessions-heading">
      <div class="p-section-head">
        <SectionHeading number="§3" id="sessions-heading"
          >회차와 출석</SectionHeading
        >
        <p class="p-count">{data.sessions.length}개</p>
      </div>
      <div class="sessions">
        {#each data.sessions as session (session.id)}
          <details class="session p-record">
            <summary
              ><strong>{session.sessionNo}회차 · {session.title}</strong><span
                >{session.date.start.slice(0, 16).replace("T", " ")} · {labels[
                  session.effectiveStatus
                ]} · 출석 {session.attendeeIds.length}명</span
              ></summary
            >
            {#if session.status === "cancelled"}
              <p class="p-hint">
                취소된 회차입니다. 회차와 출석을 변경할 수 없습니다.
              </p>
            {:else}
              <form method="POST" action="?/updateSession" class="inline-form">
                <input type="hidden" name="eventId" value={session.id} />
                <label class="p-control grow"
                  ><span class="p-label">회차 제목</span><input
                    class="p-input"
                    name="title"
                    value={session.title}
                    maxlength="120"
                    required
                  /></label
                >
                <label class="p-control"
                  ><span class="p-label">시작 일시 · 한국 시간</span><input
                    class="p-input"
                    name="date"
                    type="datetime-local"
                    value={session.date.start.slice(0, 16)}
                    required
                  /></label
                >
                <button class="p-btn" type="submit">회차 수정</button>
              </form>
              <form method="POST" action="?/saveAttendance" class="attendance">
                <input type="hidden" name="eventId" value={session.id} />
                <fieldset>
                  <legend class="p-label">참가자 출석</legend>
                  <div class="attendees">
                    {#each data.record.participantPeople as person (person.id)}<label
                        class="p-check"
                        ><input
                          type="checkbox"
                          name="attendeeIds"
                          value={person.id}
                          checked={session.attendeeIds.includes(person.id)}
                        /><span>{person.name} · {person.department}</span
                        ></label
                      >{/each}
                  </div>
                </fieldset>
                <p class="p-hint">참가자 외 현장 출석 기록은 유지합니다.</p>
                <div class="p-actions p-actions--start">
                  <button class="p-btn p-btn--primary" type="submit"
                    >출석 저장</button
                  >
                </div>
              </form>
              <form
                method="POST"
                action="?/cancelSession"
                class="cancel-form"
                onsubmit={(e) => {
                  if (
                    !confirm(
                      "이 회차를 취소할까요? 취소 후 되돌릴 수 없습니다.",
                    )
                  )
                    e.preventDefault();
                }}
              >
                <input type="hidden" name="eventId" value={session.id} /><button
                  class="p-btn p-btn--sm p-btn--danger"
                  type="submit">회차 취소</button
                >
              </form>
            {/if}
          </details>
        {:else}<p class="p-empty">
            회차가 없습니다. 위에서 첫 회차를 추가해 주세요.
          </p>{/each}
      </div>
    </section>
  </div>
</article>

<style>
  .results {
    display: grid;
    gap: 6px;
  }
  .results ul {
    margin: 4px 0 0;
    padding-left: 1.2em;
  }
  .body-note {
    margin: 0 0 12px;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
  }
  .p-hint.body-note {
    font-size: var(--text-sm);
  }
  .inline-form {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 12px;
    margin: 0;
  }
  .inline-form .grow {
    flex: 1 1 14rem;
  }
  .participants {
    margin-top: 20px;
    border-top: 1px solid var(--rule);
  }
  .session > summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 16px;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .session > summary strong {
    font-family: var(--font-serif);
    font-size: 1rem;
    font-weight: 600;
  }
  .session > summary span {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--meta);
  }
  .session[open] > summary {
    margin-bottom: 16px;
  }
  .session > form + form {
    margin-top: 20px;
  }
  .attendance {
    display: grid;
    gap: 10px;
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .attendees {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 12rem), 1fr));
    gap: 0 12px;
    padding-block: 4px;
    border-top: 1px solid var(--rule);
    border-bottom: 1px solid var(--rule);
  }
  .attendees .p-check {
    font-size: 0.875rem;
  }
  .attendance .p-hint {
    margin: 0;
  }
  @media (max-width: 520px) {
    .inline-form {
      align-items: stretch;
      flex-direction: column;
    }
    .inline-form .p-btn {
      width: 100%;
    }
  }
</style>
