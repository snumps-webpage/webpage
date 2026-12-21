<script lang="ts">
  import StudySessionEmpty from "./StudySessionEmpty.svelte";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import { STUDY_LINK_TYPES, isStudyLinkType } from "$lib/constants";
  import {
    filterStudyActivityGroups,
    matchesActivitySearch,
  } from "$lib/domain/admin-activity-groups";
  import { pickerChoice } from "$lib/domain/recorded-people";
  import { SvelteSet } from "svelte/reactivity";

  let { data, form } = $props();
  let query = $state("");
  /** 한 번이라도 펼친 활동 카드만 편집 폼과 전체 명부 체크박스를 마운트한다. */
  const openedActivities = new SvelteSet<string>();
  type ActivityRow = (typeof data.activities)[number];
  const dateOf = (activity: ActivityRow) => activity.date.start.slice(0, 10);
  const studyById = $derived(new Map(data.studies.map((s) => [s.id, s])));
  const totalSessionsByStudyId = $derived(
    new Map(
      (data.studyGroups ?? []).map((g) => [g.study.id, g.sessions.length]),
    ),
  );
  const activities = $derived(
    (data.ungroupedActivities ?? data.activities).filter(
      (activity: ActivityRow) => matchesActivitySearch(activity, query),
    ),
  );
  const studyGroups = $derived(
    filterStudyActivityGroups(data.studyGroups ?? [], query),
  );
  const eventStatus: Record<string, string> = {
    draft: "준비",
    active: "진행",
    expired: "종료",
    cancelled: "취소",
  };
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Seoul",
  });
  /** The date-only picker feeds the action's datetime `start` field. */
  function dateToStart(originalDate?: string) {
    return (event: FormDataEvent) => {
      const picked = event.formData.get("date") as string | null;
      event.formData.delete("date");
      if (picked && picked !== originalDate)
        event.formData.set("start", `${picked}T00:00`);
    };
  }
  const operationLabel: Record<string, string> = {
    activityCreated: "활동 기록을 생성했습니다.",
    activityUpdated: "활동 기록을 수정했습니다.",
    attendeesReplaced: "참석자 명단을 관리자 권한으로 교체했습니다.",
    activityDeleted: "활동 기록을 삭제했습니다.",
    studyLinked: "활동의 스터디 연결을 저장했습니다.",
  };
  /** The card whose ?/update was refused — it opens with what was typed. */
  const refusedId = $derived(
    form?.error && form.id && form.values ? form.id : null,
  );
  /**
   * 기본 정보 칸에 채울 값 — 그 활동의 수정이 거절됐으면 **제출한 값**, 아니면
   * 저장된 값(D-000098, 세미나 편집기와 같은 규칙). 보내지 않은 칸(잠긴 종류,
   * 바꾸지 않은 날짜)은 저장값이다.
   */
  function shownFor(activity: ActivityRow) {
    const v = (refusedId === activity.id ? form?.values : undefined) as
      Partial<Record<"title" | "type" | "start", string>> | undefined;
    return {
      title: v?.title ?? activity.title,
      type: v?.type || activity.type,
      date: v?.start ? v.start.slice(0, 10) : dateOf(activity),
    };
  }
  const studyLabel = (study: (typeof data.studies)[number]) =>
    `${study.semester} · ${study.title}`;
  const linkedStudy = (activity: ActivityRow) =>
    activity.studyId ? studyById.get(activity.studyId) : undefined;
  /**
   * 종류 칸의 선택지(D-000138). 스터디 회차 활동은 잠긴 칸에 지금 종류를, 그 밖의
   * 연결 활동은 '스터디'·'회식'만 — 지금 종류가 그 둘이 아니면(옛 데이터) 그 종류를
   * 맨 앞에 두어 저장된 대로 보이되, 저장하려면 둘 중 하나를 골라야 한다(서버가 거부).
   */
  function typeChoices(activity: ActivityRow): readonly string[] {
    // 종류가 '스터디'가 아닌 회차 활동(옛 데이터)은 '스터디'로 되돌릴 수만 있다(D-000237)
    if (activity.sessionStudyId && activity.type !== "스터디")
      return [activity.type, "스터디"];
    if (activity.sessionStudyId || activity.studyId === null)
      return data.activityTypes;
    return isStudyLinkType(activity.type)
      ? STUDY_LINK_TYPES
      : [activity.type, ...STUDY_LINK_TYPES];
  }
  /** A study-session activity shows its session's study, read-only (D-000088). */
  function sessionStudyLabel(studyId: string) {
    const study = studyById.get(studyId);
    return study ? studyLabel(study) : "알 수 없는 스터디";
  }
</script>

<svelte:head><title>활동 기록 관리 · SNUMPS 관리자</title></svelte:head>

{#snippet activityCard(activity: ActivityRow)}
  {@const shown = shownFor(activity)}
  {@const isExpanded =
    refusedId === activity.id || openedActivities.has(activity.id)}
  <!-- 수정이 거절되면 그 카드를 펼친 채로 — 입력한 값이 다시 채워져 있다(D-000098) -->
  <details
    class="record-card p-record"
    open={refusedId === activity.id}
    ontoggle={(event) => {
      if (event.currentTarget.open) openedActivities.add(activity.id);
    }}
  >
    <summary
      ><div>
        <span>{dateOf(activity)} · {activity.type}</span><strong
          >{activity.title}</strong
        >
      </div>
      <small
        >{activity.attendeeIds.length}명 참석 · 이벤트 {activity.linkedEventIds
          .length}개{#if activity.studyId}
          · 스터디 {linkedStudy(activity)?.title ?? "알 수 없음"}{/if}</small
      ></summary
    >
    <div class="record-body">
      <form
        method="POST"
        action="?/update"
        class="record-form"
        onformdata={dateToStart(dateOf(activity))}
      >
        <input type="hidden" name="id" value={activity.id} /><label
          class="p-control"
          ><span class="p-label">활동명</span><input
            class="p-input"
            name="title"
            value={shown.title}
          /></label
        ><label class="p-control"
          ><span class="p-label">유형</span><select
            class="p-select"
            name="type"
            disabled={activity.sessionStudyId !== null &&
              activity.type === "스터디"}
            >{#each typeChoices(activity) as type (type)}<option
                value={type}
                selected={type === shown.type}>{type}</option
              >{/each}</select
          >{#if activity.sessionStudyId !== null && activity.type !== "스터디"}<small
              class="p-hint field-note"
              >스터디 회차 활동은 종류를 '스터디'로만 되돌릴 수 있습니다.</small
            >{:else if activity.sessionStudyId !== null}<!-- 회차 활동은 종류를 잠근다 — 비활성 칸은 제출되지 않아 서버가 종류를 그대로 둔다(D-000129·138) --><small
              class="p-hint field-note"
              >스터디 회차 활동은 종류를 바꿀 수 없습니다.</small
            >{:else if activity.studyId !== null}<small
              class="p-hint field-note"
              >스터디에 연결된 활동은 종류를 '스터디'나 '회식'으로만 바꿀 수
              있습니다. 다른 종류로 바꾸려면 먼저 스터디 연결을 해제해 주세요.</small
            >{/if}</label
        ><label class="p-control"
          ><span class="p-label">날짜</span><input
            class="p-input"
            type="date"
            name="date"
            value={shown.date}
          /></label
        ><button class="p-btn" type="submit">기본 정보 수정</button>
      </form>
      {#if activity.sessionStudyId}
        <p class="study-link-fixed">
          <span class="p-label">연결 스터디</span>
          {sessionStudyLabel(activity.sessionStudyId)}
          <small
            >스터디 회차 활동은 그 회차의 스터디에 고정되어 있어 연결을 바꾸거나
            해제할 수 없습니다.</small
          >
        </p>
      {:else if isStudyLinkType(activity.type)}
        <form method="POST" action="?/setStudy" class="study-link-form">
          <input type="hidden" name="id" value={activity.id} />
          <label class="p-control"
            ><span class="p-label">연결 스터디</span><select
              class="p-select"
              name="studyId"
              ><option value="" selected={!activity.studyId}>연결 안 함</option
              >{#if activity.studyId && !linkedStudy(activity)}<option
                  value={activity.studyId}
                  selected>알 수 없는 스터디</option
                >{/if}{#each data.studies as study (study.id)}<option
                  value={study.id}
                  selected={study.id === activity.studyId}
                  >{studyLabel(study)}</option
                >{/each}</select
            ></label
          >
          <button class="p-btn" type="submit">스터디 연결 저장</button>
        </form>
      {/if}
      <form
        method="POST"
        action="?/setAttendees"
        class="attendee-form"
        onsubmit={(event) => {
          if (!confirm("현재 참석자 명단을 선택한 회원으로 전체 교체할까요?"))
            event.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={activity.id} />
        <fieldset>
          <legend class="p-label">참석자 전체 교체</legend>
          {#if isExpanded}
            <!-- 명단이 화면에 있을 때만 함께 간다. 이 값 없이 온 요청은 서버가 거절한다 —
                 명단이 그려지기 전의 제출이 참석자를 전부 지우지 않도록. -->
            <input type="hidden" name="pickerRendered" value="1" />
            <div class="member-picker">
              {#each activity.formerAttendees as person (person.id)}<label
                  class="p-check"
                  ><input
                    type="checkbox"
                    name="attendeeIds"
                    value={person.id}
                    checked
                  /><span>{person.name}<small>이전 회원</small></span></label
                >{/each}
              {#each data.members as member (member.id)}{@const choice =
                  pickerChoice(member, activity.attendeeIds)}<label
                  class="p-check"
                  ><input
                    type="checkbox"
                    name="attendeeIds"
                    value={choice.value}
                    checked={choice.checked}
                  /><span>{member.name}<small>{member.department}</small></span
                  ></label
                >{/each}
            </div>
          {/if}
        </fieldset>
        {#if isExpanded}
          <button class="p-btn p-btn--primary" type="submit">참석자 교체</button
          >
        {/if}
      </form>
      <form
        method="POST"
        action="?/delete"
        class="record-delete"
        onsubmit={(event) => {
          if (!confirm(`'${activity.title}' 활동 기록을 삭제할까요?`))
            event.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={activity.id} /><span
          class="p-hint"
          >{activity.linkedEventIds.length
            ? "연결 이벤트가 있어 현재 삭제 불가"
            : "삭제 후 복구는 백업에서만 가능"}</span
        ><button
          class="p-btn p-btn--sm p-btn--danger"
          type="submit"
          disabled={activity.linkedEventIds.length > 0}>기록 삭제</button
        >
      </form>
    </div>
  </details>
{/snippet}

<article class="activity-admin">
  <PageHead title="활동 기록 관리" meta="관리 · 활동 기록">
    {#snippet lead()}
      <p>
        이 화면의 참석자 지정은 관리자 전권 교체 예외입니다. 발표자·주최자 출석
        저장의 병합 규칙과 다릅니다.
      </p>
    {/snippet}
  </PageHead>

  <div class="p-body p-sections">
    {#if form?.success || form?.error}
      <div class="results">
        {#if form?.success && form.operation}<p
            class="p-status p-status--success"
            role="status"
          >
            {operationLabel[form.operation as string]}
          </p>{/if}
        {#if form?.error === "CONFLICT"}<p
            class="p-status p-status--error"
            role="alert"
          >
            {form.message ??
              "연결된 이벤트가 있어 삭제할 수 없습니다. 먼저 이벤트와 출석 큐를 정리해 주세요."}
          </p>{/if}
        {#if form?.error === "VALIDATION_FAILED"}<p
            class="p-status p-status--error"
            role="alert"
          >
            저장하지 않았습니다 — {Object.values(form.issues ?? {}).join(
              " · ",
            ) ||
              form.message ||
              "입력값을 확인해 주세요."}
          </p>{/if}
        {#if form?.error === "NOT_FOUND"}<p
            class="p-status p-status--error"
            role="alert"
          >
            {form.message ??
              "기록을 찾을 수 없습니다. 화면을 새로 고쳐 주세요."}
          </p>{/if}
      </div>
    {/if}

    <section aria-labelledby="activity-create-heading">
      <div class="p-section-head">
        <SectionHeading number="§1" id="activity-create-heading"
          >새 활동 기록</SectionHeading
        >
      </div>
      <form
        method="POST"
        action="?/create"
        class="record-form"
        onformdata={dateToStart()}
      >
        <label class="p-control"
          ><span class="p-label">활동명</span><input
            class="p-input"
            name="title"
            value=""
          /></label
        >
        <label class="p-control"
          ><span class="p-label">유형</span><select class="p-select" name="type"
            >{#each data.activityTypes as type (type)}<option
                value={type}
                selected={type === "세미나"}>{type}</option
              >{/each}</select
          ></label
        >
        <label class="p-control"
          ><span class="p-label">날짜</span><input
            class="p-input"
            type="date"
            name="date"
            value={today}
          /></label
        >
        <button class="p-btn p-btn--primary" type="submit">기록 생성</button>
      </form>
    </section>

    <section aria-labelledby="activity-index-heading">
      <div class="p-section-head section-title">
        <SectionHeading number="§2" id="activity-index-heading"
          >기존 활동 기록</SectionHeading
        >
        <label class="p-control search"
          ><span class="p-label">검색</span><input
            class="p-input"
            type="search"
            bind:value={query}
            placeholder="스터디명, 학기, 활동명 또는 날짜"
          /></label
        >
      </div>
      <div class="study-groups">
        {#each studyGroups as group (group.study.id)}
          <div class="study-group">
            <div class="study-group-heading">
              <div>
                <p class="p-meta">{group.study.semester} · 스터디</p>
                <h3>{group.study.title}</h3>
              </div>
              <a
                class="p-btn p-btn--sm"
                href={`/admin/studies/${group.study.id}`}>스터디 관리</a
              >
            </div>
            <details
              class="p-details"
              open={Boolean(query.trim()) ||
                group.sessions.some(
                  (session) => session.activity?.id === refusedId,
                ) ||
                group.linkedActivities.some(
                  (activity) => activity.id === refusedId,
                )}
            >
              <summary
                ><span class="group-count"
                  >참가자 {group.study.participantCount}명 · 회차 {totalSessionsByStudyId.get(
                    group.study.id,
                  ) ?? group.sessions.length}개</span
                ><span>회차·연결 활동 펼치기</span></summary
              >
              <div class="study-group-body">
                {#each group.sessions as session (session.event.id)}
                  <div class="session-row">
                    <p class="session-label">
                      {session.event.sessionNo
                        ? `${session.event.sessionNo}회차`
                        : "회차"} · {eventStatus[session.event.status] ??
                        session.event.status} · {session.event.date.start.slice(
                        0,
                        10,
                      )}
                    </p>
                    {#if session.activity}{@render activityCard(
                        session.activity,
                      )}{:else}<p class="p-empty">
                        {session.event.title} · 활동 기록을 확인해 주세요.
                      </p>{/if}
                  </div>
                {:else}<StudySessionEmpty
                    totalSessions={totalSessionsByStudyId.get(group.study.id) ??
                      group.sessions.length}
                  />{/each}
                {#if group.linkedActivities.length}<h4>연결 활동</h4>
                  <p class="p-hint">
                    회차 이벤트에 연결되지 않은 활동입니다.
                  </p>{/if}
                {#each group.linkedActivities as activity (activity.id)}{@render activityCard(
                    activity,
                  )}{/each}
              </div>
            </details>
          </div>
        {/each}
      </div>
      <h3 class="other-activities-title">기타 활동 기록</h3>
      <div class="record-list">
        {#each activities as activity (activity.id)}
          {@render activityCard(activity)}
        {:else}<p class="p-empty">검색 조건에 맞는 활동이 없습니다.</p>{/each}
      </div>
    </section>
    <p class="p-meta data-freshness">
      데이터 기준 {new Date(data.generatedAt).toLocaleString("ko-KR")}
    </p>
  </div>
</article>

<style>
  .results {
    display: grid;
    gap: 6px;
  }
  .section-title {
    align-items: end;
  }
  .section-title .search {
    width: min(100%, 21rem);
  }
  .record-form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 10rem 10rem auto;
    gap: 12px;
    align-items: end;
    min-width: 0;
  }
  small.p-hint {
    display: block;
  }
  .study-groups {
    border-top: 2px solid var(--rule-strong);
  }
  .study-group {
    padding-block: 14px;
    border-bottom: 1px solid var(--rule);
  }
  .study-group-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
  }
  .study-group-heading h3 {
    margin: 2px 0 0;
    font-family: var(--font-serif);
    font-size: 1.0625rem;
    font-weight: 600;
  }
  .study-group-heading a {
    flex-shrink: 0;
  }
  .p-details > summary {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 4px 16px;
  }
  .group-count {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--meta);
  }
  .study-group-body {
    display: grid;
    padding-left: 16px;
    border-left: 2px solid var(--rule);
  }
  .study-group-body h4 {
    margin: 16px 0 2px;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
  }
  .study-group-body .p-hint {
    margin: 0 0 8px;
  }
  .session-label {
    margin: 12px 0 0;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .other-activities-title {
    margin: 32px 0 12px;
    font-family: var(--font-serif);
    font-size: 1.0625rem;
    font-weight: 600;
  }
  .record-list {
    display: grid;
  }
  .record-card > summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 16px;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .record-card > summary div {
    display: grid;
    gap: 2px;
  }
  .record-card > summary span,
  .record-card > summary small {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--meta);
  }
  .record-card > summary strong {
    font-family: var(--font-serif);
    font-size: 1rem;
    font-weight: 600;
    color: var(--ink);
  }
  .record-body {
    display: grid;
    gap: 20px;
    margin-top: 16px;
    min-width: 0;
  }
  .study-link-form {
    display: flex;
    align-items: end;
    gap: 12px;
  }
  .study-link-fixed {
    display: grid;
    gap: 2px;
    margin: 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .study-link-form label {
    flex: 1;
    min-width: 0;
  }
  .attendee-form {
    display: grid;
    gap: 12px;
  }
  .attendee-form fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .attendee-form button {
    justify-self: end;
  }
  .member-picker {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 12rem), 1fr));
    gap: 0 12px;
    max-height: 22rem;
    overflow-y: auto;
    border-top: 1px solid var(--rule);
    border-bottom: 1px solid var(--rule);
  }
  .member-picker .p-check {
    border-bottom: 1px solid var(--rule-row);
  }
  .member-picker span {
    display: grid;
    font-size: 0.875rem;
    line-height: 1.4;
  }
  .member-picker small {
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .record-delete {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-top: 14px;
    border-top: 1px solid var(--rule);
  }
  .data-freshness {
    text-align: right;
  }
  @media (max-width: 800px) {
    .record-form {
      grid-template-columns: 1fr 1fr;
    }
    .record-form label:first-of-type {
      grid-column: 1 / -1;
    }
  }
  @media (max-width: 560px) {
    .record-form {
      grid-template-columns: 1fr;
    }
    .record-form label:first-of-type {
      grid-column: auto;
    }
    .section-title,
    .study-link-form,
    .record-delete {
      align-items: stretch;
      flex-direction: column;
    }
    .section-title .search {
      width: 100%;
    }
    .study-link-form button,
    .attendee-form button,
    .record-delete button {
      width: 100%;
    }
    .study-group-body {
      padding-left: 10px;
    }
  }
</style>
