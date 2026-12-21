<script lang="ts">
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import { pickerChoice, formerIds } from "$lib/domain/recorded-people";
  import SpeakerFields from "$lib/components/seminar/SpeakerFields.svelte";
  let { data, form } = $props();
  const labels: Record<string, string> = {
    unscheduled: "일정 미정",
    scheduled: "공개 준비",
    published: "공개됨",
    cancelled: "취소됨",
  };
  const tones: Record<string, string> = {
    unscheduled: "p-tag--warn",
    scheduled: "",
    published: "p-tag--accent",
    cancelled: "p-tag--muted",
  };
</script>

<svelte:head><title>{data.parent.title} · 세미나 관리</title></svelte:head>
<article>
  <PageHead title={data.parent.title} meta="관리 · 세미나 묶음 · 회차와 출석">
    {#snippet actions()}
      <a class="p-btn" href="/admin/seminar-series">← 세미나 묶음 목록</a>
    {/snippet}
  </PageHead>

  <div class="p-body p-sections">
    {#if form?.error}<Notice tone="error" role="alert">
        저장하지 못했습니다. {form.error} 입력값과 현재 상태를 확인해 주세요.
      </Notice>{:else if form?.success}<Notice tone="success" role="status">
        저장했습니다.
      </Notice>{/if}

    <section aria-labelledby="series-info-heading">
      <div class="p-section-head">
        <SectionHeading number="§1" id="series-info-heading"
          >공통 정보</SectionHeading
        >
      </div>
      <details class="p-details panel">
        <summary>공통 제목·소개 수정</summary>
        <form method="POST" action="?/update">
          <label class="p-control"
            ><span class="p-label">공통 제목</span>
            <input
              class="p-input"
              name="title"
              value={data.parent.title}
              required
              maxlength="300"
            />
          </label>
          <label class="p-control"
            ><span class="p-label">소개</span>
            <textarea
              class="p-textarea"
              name="description"
              rows="3"
              maxlength="20000">{data.parent.description}</textarea
            >
          </label>
          <p class="p-hint">
            기존 회차의 제목·자료·공지 내용은 바뀌지 않습니다.
          </p>
          <button class="p-btn p-btn--primary" type="submit"
            >공통 정보 저장</button
          >
        </form>
      </details>
    </section>

    <section aria-labelledby="session-create-heading">
      <div class="p-section-head">
        <SectionHeading number="§2" id="session-create-heading"
          >새 회차 추가</SectionHeading
        >
      </div>
      <form method="POST" action="?/createSession" class="create-session">
        <div class="p-form-grid">
          <label class="p-control"
            ><span class="p-label">회차 제목</span>
            <input
              class="p-input"
              name="title"
              maxlength="300"
              placeholder="비우면 공통 제목과 회차 번호 사용"
            />
          </label>
          <label class="p-control"
            ><span class="p-label">학기</span>
            <input
              class="p-input"
              name="semester"
              value={data.currentTerm}
              required
              pattern={"[0-9]{2}-[12SW]"}
            />
          </label>
        </div>
        <fieldset class="plain-fieldset">
          <legend class="p-label">발표자</legend>
          <SpeakerFields
            presenters={[]}
            externals={[]}
            issues={form?.scope === "session" ? (form.issues ?? {}) : {}}
          />
        </fieldset>
        <p class="p-hint">
          일정 미정 회차로 만듭니다. 이후 해당 회차의 일정·공개 화면에서
          운영하세요. 관리자 직접 추가 회차는 전 회원 자동 공지를 보내지
          않습니다.
        </p>
        <button class="p-btn p-btn--primary" type="submit">회차 만들기</button>
      </form>
    </section>

    <section aria-labelledby="sessions-heading">
      <div class="p-section-head">
        <SectionHeading number="§3" id="sessions-heading"
          >회차와 출석</SectionHeading
        >
        <span class="p-count">{data.sessions.length}개</span>
      </div>
      <div class="session-list">
        {#each data.sessions as session (session.id)}
          <details class="session" open={form?.seminarId === session.id}>
            <summary
              ><span class="session-title"
                ><span class="session-no p-mono">{session.sessionNo}회차</span>
                {session.title}</span
              >
              <span class="p-tag {tones[session.publicationStatus] ?? ''}"
                >{labels[session.publicationStatus]}</span
              ></summary
            >
            <div class="session-body">
              <dl class="p-dl session-meta">
                <dt>발표자</dt>
                <dd>{session.speakerLine || "미지정"}</dd>
                <dt>일정</dt>
                <dd>
                  {session.schedule
                    ? new Date(session.schedule.startsAt).toLocaleDateString(
                        "ko-KR",
                        {
                          timeZone: "Asia/Seoul",
                        },
                      )
                    : "일정 미정"}{session.schedule?.startTime
                    ? ` ${session.schedule.startTime}`
                    : ""}{session.schedule
                    ? ` · ${session.schedule.location}`
                    : ""}
                </dd>
              </dl>
              <div class="links">
                <a
                  class="p-btn p-btn--sm"
                  href={`/admin/seminars#seminar-${session.id}`}
                  >이 회차 일정·공개·취소</a
                ><a href={`/admin/seminars#seminar-record-${session.id}`}
                  >발표자·자료 수정</a
                ><a href={`/archive/seminars/${session.id}`}>회차 상세</a>
              </div>
              {#if session.eventId && session.publicationStatus !== "cancelled"}
                <form method="POST" action="?/saveAttendance">
                  <input type="hidden" name="seminarId" value={session.id} />
                  <fieldset class="plain-fieldset">
                    <legend class="p-label">이 회차 출석자</legend>
                    <div class="people">
                      {#each data.pickers as member (member.id)}{@const choice =
                          pickerChoice(member, session.attendeeIds)}<label
                          class="p-check person"
                          ><input
                            type="checkbox"
                            name="attendeeIds"
                            value={choice.value}
                            checked={choice.checked}
                          /><span
                            >{member.name}
                            <small>{member.department}</small></span
                          ></label
                        >{/each}
                      {#each formerIds(session.attendeeIds, data.pickers) as id (id)}<label
                          class="p-check person"
                          ><input
                            type="checkbox"
                            name="attendeeIds"
                            value={id}
                            checked
                          /><span>기존 출석자 ({id})</span></label
                        >{/each}
                    </div>
                  </fieldset>
                  <p class="p-hint">
                    선택한 명단으로 이 회차의 출석을 저장합니다. 다른 회차의
                    출석은 바뀌지 않습니다.
                  </p>
                  <button class="p-btn p-btn--primary p-btn--sm" type="submit"
                    >출석 저장</button
                  >
                </form>
              {:else}<p class="p-hint">
                  {session.publicationStatus === "cancelled"
                    ? "취소된 회차의 기존 출석은 보존됩니다."
                    : "일정 확정 후 공개하면 출석을 관리할 수 있습니다."}
                </p>{/if}
            </div>
          </details>
        {:else}<p class="p-empty">
            회차가 없습니다. 위에서 첫 회차를 추가하세요.
          </p>{/each}
      </div>
    </section>
  </div>
</article>

<style>
  form {
    display: grid;
    gap: 16px;
    min-width: 0;
  }
  .panel form {
    max-width: 44rem;
    padding-bottom: 8px;
  }
  form button {
    justify-self: start;
  }
  .plain-fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .plain-fieldset legend {
    float: left;
    width: 100%;
    padding: 0;
  }
  .session-list {
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
  }
  .session + .session {
    border-top: 1px solid var(--rule);
  }
  .session > summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px 16px;
    min-height: var(--touch);
    padding: 12px 0;
    cursor: pointer;
  }
  .session-title {
    font-family: var(--font-serif);
    font-weight: 600;
  }
  .session-no {
    margin-right: 6px;
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--section-no);
  }
  .session-body {
    display: grid;
    gap: 14px;
    padding: 0 0 20px;
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .people {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr));
    gap: 2px 16px;
    max-height: 18rem;
    overflow: auto;
    padding: 4px 0;
    border-block: 1px solid var(--rule-row);
  }
  .person small {
    color: var(--meta);
  }
</style>
