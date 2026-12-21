<script lang="ts">
  import type { AdminStudyRecord } from "$lib/domain/admin-records";
  import AdminDirectUploadForm from "$lib/components/admin/AdminDirectUploadForm.svelte";
  import AdminStudyParticipantEditor from "$lib/components/admin/AdminStudyParticipantEditor.svelte";
  import {
    organizerChoices,
    type DirectoryPicker,
  } from "$lib/domain/recorded-people";
  import { isStudyClosed } from "$lib/domain/studies";
  import { uploadLimitMb } from "$lib/domain/uploads";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  export interface StudyRecordFormState {
    success?: boolean;
    operation?: string;
    scope?: string;
    id?: string;
    error?: string;
    message?: string;
    issues?: Record<string, string>;
    values?: Record<string, string>;
  }

  interface MemberOption {
    id: string;
    name: string;
    department: string;
  }

  let {
    records,
    members,
    pickers,
    currentTerm,
    form = null,
  }: {
    records: AdminStudyRecord[];
    members: MemberOption[];
    /** the merged directory — participant editor (D-000057) */
    pickers: DirectoryPicker[];
    currentTerm: string;
    form?: StudyRecordFormState | null;
  } = $props();

  let query = $state("");
  const filtered = $derived.by(() => {
    const normalized = query.trim().toLocaleLowerCase("ko-KR");
    return records.filter(
      (record) =>
        !normalized ||
        [record.title, record.term, ...record.organizerNames].some((value) =>
          value.toLocaleLowerCase("ko-KR").includes(normalized),
        ),
    );
  });
  const issuesFor = (scope: string, id?: string) =>
    form?.scope === scope && (id === undefined || form.id === id)
      ? (form.issues ?? {})
      : {};
  const createIssues = $derived(issuesFor("record-create"));
  const messages: Record<string, string> = {
    studyRecordCreated: "스터디 레코드를 생성했습니다.",
    studyRecordUpdated: "스터디 기본 정보를 수정했습니다.",
    studyOrganizerSet: "주최자를 변경하고 대기 중인 양도를 취소했습니다.",
    studyParticipantsSet: "스터디 참가자 명단을 저장했습니다.",
    studyFileAdded: "스터디 파일 메타데이터를 등록했습니다.",
    studyFileRemoved: "스터디 파일 연결을 제거했습니다.",
    studyRecordDeleted: "스터디 레코드를 삭제했습니다.",
  };
</script>

<section class="study-records" aria-labelledby="study-record-heading">
  <div class="p-section-head">
    <SectionHeading number="§2" id="study-record-heading"
      >스터디 레코드 편집</SectionHeading
    >
    <p class="p-hint">공개 목록과 운영 화면이 같은 레코드를 사용합니다.</p>
  </div>

  {#if form?.success && form.operation && messages[form.operation]}
    <p class="p-status p-status--success" role="status">
      {messages[form.operation]}
    </p>
  {/if}
  {#if form?.error === "CONFLICT"}
    <p class="p-status p-status--error" role="alert">
      {form.message ??
        "출석 회차나 연결된 활동이 있는 스터디는 삭제할 수 없습니다. 활동 기록 관리에서 연결을 먼저 풀어 주세요."}
    </p>
  {/if}

  {#if form?.error === "VALIDATION_FAILED" && !form.scope}
    <p class="p-status p-status--error" role="alert">
      저장하지 않았습니다 — {form.message ?? "입력값을 확인해 주세요."}
    </p>
  {/if}
  {#if form?.error === "NOT_FOUND"}
    <p class="p-status p-status--error" role="alert">
      {form.message ??
        "스터디 레코드를 찾을 수 없습니다. 화면을 새로 고쳐 주세요."}
    </p>
  {/if}

  <details
    class="create-record p-details"
    open={form?.scope === "record-create"}
  >
    <summary>새 스터디 레코드 생성</summary>
    <form method="POST" action="?/create" class="record-form">
      <div class="p-form-grid field-grid">
        <label class="p-control title-field">
          <span class="p-label">제목</span>
          <input
            class="p-input"
            name="title"
            value={form?.scope === "record-create"
              ? (form.values?.title ?? "")
              : ""}
            aria-invalid={!!createIssues.title}
          />
          {#if createIssues.title}<small class="p-error"
              >{createIssues.title}</small
            >{/if}
        </label>
        <label class="p-control">
          <span class="p-label">학기</span>
          <input
            class="p-input"
            name="semester"
            value={form?.scope === "record-create"
              ? (form.values?.term ?? currentTerm)
              : currentTerm}
            aria-invalid={!!createIssues.term}
          />
          {#if createIssues.term}<small class="p-error"
              >{createIssues.term}</small
            >{/if}
        </label>
        <label class="p-control">
          <span class="p-label">주최자</span>
          <select
            class="p-select"
            name="organizerId"
            aria-invalid={!!createIssues.organizerId}
          >
            <option value="">회원 선택</option>
            {#each members as member (member.id)}
              <option
                value={member.id}
                selected={form?.scope === "record-create" &&
                  form.values?.organizerId === member.id}
                >{member.name} · {member.department}</option
              >
            {/each}
          </select>
          {#if createIssues.organizerId}<small class="p-error"
              >{createIssues.organizerId}</small
            >{/if}
        </label>
        <label class="p-control p-span-all">
          <span class="p-label">설명</span>
          <textarea
            class="p-textarea"
            name="description"
            rows="3"
            aria-invalid={!!createIssues.description}
            >{form?.scope === "record-create"
              ? (form.values?.description ?? "")
              : ""}</textarea
          >
          {#if createIssues.description}<small class="p-error"
              >{createIssues.description}</small
            >{/if}
        </label>
        <label class="p-control p-span-all">
          <span class="p-label">교재·자료</span>
          <input
            class="p-input"
            name="textbook"
            value={form?.scope === "record-create"
              ? (form.values?.material ?? "")
              : ""}
            aria-invalid={!!createIssues.material}
          />
          {#if createIssues.material}<small class="p-error"
              >{createIssues.material}</small
            >{/if}
        </label>
      </div>
      <div class="p-actions">
        <button class="p-btn p-btn--primary" type="submit">레코드 생성</button>
      </div>
    </form>
  </details>

  <div class="record-tools p-toolbar">
    <label class="p-control"
      ><span class="p-label">레코드 검색</span><input
        class="p-input"
        type="search"
        bind:value={query}
        placeholder="제목, 학기, 주최자"
      /></label
    >
    <span class="p-count">{filtered.length} / {records.length}</span>
  </div>

  <div class="record-list">
    {#each filtered as record (record.id)}
      {@const updateIssues = issuesFor("record-update", record.id)}
      {@const fileIssues = issuesFor("record-file", record.id)}
      {@const choices = organizerChoices(
        isStudyClosed(record.status),
        record.organizerIds,
        members,
        pickers,
      )}
      <details class="record-card p-record">
        <summary>
          <div>
            <span>{record.term} · 회차 {record.sessionCount}개</span><strong
              >{record.title}</strong
            >
          </div>
          <small
            >{record.organizerNames.join(", ")} · 참가 {record.participantIds
              .length}명 · 파일 {record.files.length}개</small
          >
        </summary>
        <div class="record-body">
          <a
            class="p-btn p-btn--sm manage-link"
            href={`/admin/studies/${record.id}`}>참가자·회차·출석 관리</a
          >
          <form method="POST" action="?/update" class="record-form">
            <input type="hidden" name="id" value={record.id} />
            <div class="p-form-grid field-grid">
              <label class="p-control title-field"
                ><span class="p-label">제목</span><input
                  class="p-input"
                  name="title"
                  value={record.title}
                  aria-invalid={!!updateIssues.title}
                />{#if updateIssues.title}<small class="p-error"
                    >{updateIssues.title}</small
                  >{/if}</label
              >
              <label class="p-control"
                ><span class="p-label">학기</span><input
                  class="p-input"
                  name="semester"
                  value={record.term}
                  aria-invalid={!!updateIssues.term}
                />{#if updateIssues.term}<small class="p-error"
                    >{updateIssues.term}</small
                  >{/if}</label
              >
              <label class="p-control p-span-all"
                ><span class="p-label">설명</span><textarea
                  class="p-textarea"
                  name="description"
                  rows="3"
                  aria-invalid={!!updateIssues.description}
                  >{record.description}</textarea
                >{#if updateIssues.description}<small class="p-error"
                    >{updateIssues.description}</small
                  >{/if}</label
              >
              <label class="p-control p-span-all"
                ><span class="p-label">교재·자료</span><input
                  class="p-input"
                  name="textbook"
                  value={record.material}
                  aria-invalid={!!updateIssues.material}
                />{#if updateIssues.material}<small class="p-error"
                    >{updateIssues.material}</small
                  >{/if}</label
              >
            </div>
            <div class="p-actions">
              <button class="p-btn" type="submit">기본 정보 수정</button>
            </div>
          </form>

          <section class="organizer-section">
            <div>
              <h3 class="sub-title">주최자 강제 변경</h3>
              <p>
                현재 주최자: {record.organizerNames.join(", ")}. 변경하면 대기
                중인 양도 요청은 취소되고 관리자 변경 이력이 남습니다.
              </p>
              <p>
                {isStudyClosed(record.status)
                  ? "종료·취소된 스터디라 통합 명부 전원(이전 회원·탈퇴 회원 포함)에서 고를 수 있습니다."
                  : "모집 중·진행 중인 스터디는 운영 명단의 회원만 주최자가 될 수 있습니다."}
              </p>
            </div>
            <form
              method="POST"
              action="?/setOrganizer"
              onsubmit={(event) => {
                if (!confirm("주최자를 변경하고 대기 중인 양도를 취소할까요?"))
                  event.preventDefault();
              }}
            >
              <input type="hidden" name="id" value={record.id} />
              <select
                class="p-select"
                name="organizerId"
                aria-label="새 주최자"
              >
                {#if !choices.some((choice) => choice.selected)}<option
                    value=""
                    selected>주최자 선택</option
                  >{/if}
                {#each choices as choice (choice.value)}<option
                    value={choice.value}
                    selected={choice.selected}>{choice.label}</option
                  >{/each}
              </select>
              <button class="p-btn" type="submit">주최자 변경</button>
            </form>
          </section>

          <AdminStudyParticipantEditor {record} {pickers} />

          <section class="file-section">
            <h3 class="sub-title">교재·활동 자료</h3>
            {#if record.files.length}
              <ul>
                {#each record.files as file (file.id)}<li>
                    <div>
                      <strong>{file.name}</strong><span
                        >{file.kind}{#if file.size !== null}
                          · {(file.size / 1024).toFixed(1)} KB{/if}</span
                      >
                    </div>
                    <form
                      method="POST"
                      action="?/removeFile"
                      onsubmit={(event) => {
                        if (
                          !confirm(
                            "이 파일을 삭제합니다. 기록에서 빠지고 저장소에서도 지워집니다. (백업 사본은 남습니다)",
                          )
                        )
                          event.preventDefault();
                      }}
                    >
                      <input type="hidden" name="id" value={record.id} /><input
                        type="hidden"
                        name="s3Key"
                        value={file.id}
                      /><button
                        class="p-btn p-btn--sm p-btn--danger"
                        type="submit">제거</button
                      >
                    </form>
                  </li>{/each}
              </ul>
            {/if}
            <AdminDirectUploadForm
              recordId={record.id}
              action="?/addFile"
              inputName="file"
              label="활동 사진 · JPEG/PNG/WebP · 최대 {uploadLimitMb(
                'study-photo',
              )}MB"
              imagePurpose="study-photo"
              issue={fileIssues.file}
              buttonLabel="사진 등록"
            />
          </section>

          <form
            method="POST"
            action="?/delete"
            class="record-delete"
            onsubmit={(event) => {
              if (!confirm(`'${record.title}' 스터디 레코드를 삭제할까요?`))
                event.preventDefault();
            }}
          >
            <input type="hidden" name="id" value={record.id} />
            <span class="p-hint"
              >{record.sessionCount > 0
                ? "출석 회차가 있어 삭제 불가"
                : record.linkedActivityCount > 0
                  ? `연결된 활동 ${record.linkedActivityCount}개가 있어 삭제 불가 — 활동 기록 관리에서 연결 해제`
                  : "삭제 시 공개 아카이브에서도 제거"}</span
            >
            <button
              class="p-btn p-btn--sm p-btn--danger"
              type="submit"
              disabled={record.sessionCount > 0 ||
                record.linkedActivityCount > 0}>레코드 삭제</button
            >
          </form>
        </div>
      </details>
    {:else}
      <p class="p-empty">검색 조건에 맞는 스터디 레코드가 없습니다.</p>
    {/each}
  </div>
</section>

<style>
  .study-records {
    min-width: 0;
  }
  .p-status {
    margin-bottom: 12px;
  }
  .create-record {
    margin-bottom: 20px;
    padding-block: 4px 12px;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 1px solid var(--rule);
  }
  .record-form {
    display: grid;
    gap: 14px;
    min-width: 0;
  }
  small.p-error {
    display: block;
  }
  .record-tools {
    align-items: end;
  }
  .record-tools label {
    flex: 1 1 16rem;
  }
  .record-list {
    min-width: 0;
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
    font-size: 1.0625rem;
    font-weight: 600;
    color: var(--ink);
  }
  .record-body {
    display: grid;
    gap: 20px;
    margin-top: 16px;
    min-width: 0;
  }
  .manage-link {
    justify-self: start;
  }
  .record-body > .record-form {
    padding-bottom: 20px;
    border-bottom: 1px solid var(--rule);
  }
  .sub-title {
    margin: 0 0 6px;
    font-family: var(--font-serif);
    font-size: 1rem;
    font-weight: 600;
  }
  .organizer-section {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(18rem, 0.8fr);
    align-items: end;
    gap: 12px 20px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--rule);
  }
  .organizer-section p {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--ink-3);
  }
  .organizer-section form {
    display: flex;
    gap: 8px;
  }
  .file-section ul {
    margin: 0 0 12px;
    padding: 0;
    list-style: none;
  }
  .file-section li,
  .record-delete {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .file-section li {
    padding: 8px 0;
    border-bottom: 1px solid var(--rule-row);
  }
  .file-section li div {
    display: grid;
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .file-section li span {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .record-delete {
    padding-top: 14px;
    border-top: 1px solid var(--rule);
  }
  .record-delete .p-hint {
    margin: 0;
  }
  @media (max-width: 760px) {
    .organizer-section {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 520px) {
    .organizer-section form,
    .record-delete {
      align-items: stretch;
      flex-direction: column;
    }
    .organizer-section button,
    .record-delete button {
      width: 100%;
    }
  }
</style>
