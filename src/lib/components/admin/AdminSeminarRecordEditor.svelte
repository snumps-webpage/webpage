<script lang="ts">
  import type { AdminSeminarRecord } from "$lib/domain/admin-records";
  import AdminDirectUploadForm from "$lib/components/admin/AdminDirectUploadForm.svelte";
  import PosterUploadField from "$lib/components/poster/PosterUploadField.svelte";
  import SeminarVideoRows from "$lib/components/admin/SeminarVideoRows.svelte";
  import { uploadLimitMb } from "$lib/domain/uploads";
  import SpeakerFields, {
    type PresenterChip,
  } from "$lib/components/seminar/SpeakerFields.svelte";
  import type { ExternalSpeaker } from "$lib/domain/speakers";
  import { formatKstMediumDateTime } from "$lib/domain/date-format";
  import { SvelteSet } from "svelte/reactivity";

  export interface SeminarRecordFormState {
    success?: boolean;
    operation?: string;
    scope?: string;
    id?: string;
    error?: string;
    issues?: Record<string, string>;
    values?: Record<string, string>;
    speakers?: { presenters: PresenterChip[]; externals: ExternalSpeaker[] };
    videoRows?: { url: string; title: string }[];
  }

  let {
    records,
    currentTerm,
    form = null,
    number = "§5",
  }: {
    records: AdminSeminarRecord[];
    currentTerm: string;
    form?: SeminarRecordFormState | null;
    /** section number in the page's sequence */
    number?: string;
  } = $props();

  let query = $state("");
  /** 한 번이라도 펼친 레코드 — 그 레코드의 편집 폼만 만든다. */
  const opened = new SvelteSet<string>();
  let posterUploading = $state(false);
  // 검색 문자열은 레코드가 바뀔 때만 만든다 — 입력할 때마다 모든 레코드의 모든
  // 칸을 다시 소문자로 바꾸지 않는다.
  const searchable = $derived(
    records.map((record) => ({
      record,
      text: [
        record.title,
        record.term,
        kindText(record.kind),
        record.speakerLine,
      ]
        .join("\n")
        .toLocaleLowerCase("ko-KR"),
    })),
  );
  const filtered = $derived.by(() => {
    const normalized = query.trim().toLocaleLowerCase("ko-KR");
    return normalized
      ? searchable
          .filter((r) => r.text.includes(normalized))
          .map((r) => r.record)
      : records;
  });
  const issuesFor = (scope: string, id?: string) =>
    form?.scope === scope && (id === undefined || form.id === id)
      ? (form.issues ?? {})
      : {};
  const createIssues = $derived(issuesFor("record-create"));
  /**
   * 수정 폼에 채울 값 — 그 레코드의 수정이 거절됐으면 **제출한 값**, 아니면 저장된
   * 값. 거절된 뒤 저장값을 다시 보이면 방금 입력한 것이 사라져 오류를 고칠 수 없다.
   */
  function shownFor(record: AdminSeminarRecord) {
    const refused =
      form?.scope === "record-update" && form.id === record.id && form.values
        ? form
        : null;
    if (!refused?.values) {
      return {
        title: record.title,
        term: record.term,
        kind: record.kind ?? "",
        durationMinutes: record.durationMinutes ?? "",
        description: record.description,
        prerequisites: record.prerequisites,
        presenters: record.presenters,
        externals: record.externals,
        videos: record.videos,
      };
    }
    const v = refused.values;
    return {
      title: v.title ?? record.title,
      term: v.term ?? record.term,
      kind: v.kind ?? record.kind ?? "",
      durationMinutes: v.durationMinutes ?? record.durationMinutes ?? "",
      description: v.description ?? record.description,
      prerequisites: v.prerequisites ?? record.prerequisites,
      presenters: refused.speakers?.presenters ?? record.presenters,
      externals: refused.speakers?.externals ?? record.externals,
      videos: refused.videoRows ?? record.videos,
    };
  }
  const messages: Record<string, string> = {
    seminarRecordCreated:
      "세미나 레코드를 생성했습니다. 일정은 위 공개 흐름에서 별도로 입력해 주세요.",
    seminarRecordUpdated: "세미나 기본 정보를 수정했습니다.",
    seminarFileAdded: "세미나 파일 메타데이터를 등록했습니다.",
    seminarFileRemoved: "세미나 파일 연결을 제거했습니다.",
    seminarRecordDeleted: "세미나 레코드를 삭제했습니다.",
  };
  const kindLabel = { regular: "정기", irregular: "비정기" } as const;
  /** null = not known (migrated rows) — shown as such, never guessed. */
  const kindText = (kind: AdminSeminarRecord["kind"]) =>
    kind ? kindLabel[kind] : "구분 미상";

  const scheduleLabel = (value: string | null) =>
    value ? formatKstMediumDateTime(value) : "일정 미정";
</script>

<section class="seminar-records" aria-labelledby="seminar-record-heading">
  <div class="p-section-head">
    <h2 id="seminar-record-heading" class="records-heading">
      <span class="records-no">{number}</span>세미나 레코드 편집
    </h2>
    <p class="p-count">승인·일정·공개 흐름과 같은 원본을 사용합니다.</p>
  </div>

  {#if form?.success && form.operation && messages[form.operation]}
    <p class="p-status p-status--success status-line" role="status">
      {messages[form.operation]}
    </p>
  {/if}
  {#if form?.error === "CONFLICT"}
    <p class="p-status p-status--error status-line" role="alert">
      출석 기록이나 갤러리가 연결되어 있어 삭제할 수 없습니다. 활동 편집에서
      출석자를 먼저 정리하세요.
    </p>
  {/if}

  <details
    class="p-details create-record"
    open={form?.scope === "record-create"}
  >
    <summary>새 세미나 레코드 생성</summary>
    <form
      method="POST"
      action="?/create"
      class="record-form"
      onsubmit={(event) => {
        if (posterUploading) event.preventDefault();
      }}
    >
      <div class="field-grid">
        <label class="p-control title-field"
          ><span class="p-label">제목</span><input
            class="p-input p-input--sm"
            name="title"
            value={form?.scope === "record-create"
              ? (form.values?.title ?? "")
              : ""}
            aria-invalid={!!createIssues.title}
          />{#if createIssues.title}<small class="p-error"
              >{createIssues.title}</small
            >{/if}</label
        >
        <label class="p-control"
          ><span class="p-label">학기</span><input
            class="p-input p-input--sm"
            name="semester"
            value={form?.scope === "record-create"
              ? (form.values?.term ?? currentTerm)
              : currentTerm}
            aria-invalid={!!createIssues.term}
          />{#if createIssues.term}<small class="p-error"
              >{createIssues.term}</small
            >{/if}</label
        >
        <label class="p-control"
          ><span class="p-label">구분</span><select
            class="p-select p-select--sm"
            name="kind"
            aria-invalid={!!createIssues.kind}
            ><option value="regular">정기</option><option
              value="irregular"
              selected={form?.scope === "record-create" &&
                form.values?.kind === "irregular"}>비정기</option
            ><option
              value=""
              selected={form?.scope === "record-create" &&
                form.values?.kind === ""}>미상</option
            ></select
          >{#if createIssues.kind}<small class="p-error"
              >{createIssues.kind}</small
            >{/if}</label
        >
        <label class="p-control"
          ><span class="p-label">소요 시간(분)</span><input
            class="p-input p-input--sm"
            type="number"
            name="durationMinutes"
            min="10"
            max="600"
            value={form?.scope === "record-create"
              ? (form.values?.durationMinutes ?? "60")
              : "60"}
            aria-invalid={!!createIssues.durationMinutes}
          />{#if createIssues.durationMinutes}<small class="p-error"
              >{createIssues.durationMinutes}</small
            >{/if}</label
        >
        <label class="p-control wide"
          ><span class="p-label">설명</span><textarea
            class="p-textarea"
            name="description"
            rows="3"
            aria-invalid={!!createIssues.description}
            >{form?.scope === "record-create"
              ? (form.values?.description ?? "")
              : ""}</textarea
          >{#if createIssues.description}<small class="p-error"
              >{createIssues.description}</small
            >{/if}</label
        >
        <label class="p-control wide"
          ><span class="p-label">선수지식</span><input
            class="p-input p-input--sm"
            name="prerequisites"
            value={form?.scope === "record-create"
              ? (form.values?.prerequisites ?? "")
              : ""}
            aria-invalid={!!createIssues.prerequisites}
          />{#if createIssues.prerequisites}<small class="p-error"
              >{createIssues.prerequisites}</small
            >{/if}</label
        >
      </div>
      <SeminarVideoRows issue={createIssues.videos} />
      <fieldset class="member-picker">
        <legend class="p-label">발표자</legend>
        <SpeakerFields
          presenters={form?.scope === "record-create"
            ? (form.speakers?.presenters ?? [])
            : []}
          externals={form?.scope === "record-create"
            ? (form.speakers?.externals ?? [])
            : []}
          issues={createIssues}
        />
      </fieldset>
      <div class="poster-field">
        <span class="p-label">포스터 (선택 · PNG/JPEG)</span>
        <PosterUploadField
          bind:uploading={posterUploading}
          label="포스터 파일 (선택 · 최대 {uploadLimitMb('seminar-poster')}MB)"
        />
      </div>
      <button
        class="p-btn p-btn--primary create-submit"
        type="submit"
        disabled={posterUploading}>레코드 생성</button
      >
    </form>
  </details>

  <div class="p-toolbar record-tools">
    <label class="p-control"
      ><span class="p-label">레코드 검색</span><input
        class="p-input p-input--sm"
        type="search"
        bind:value={query}
        placeholder="제목, 학기, 발표자"
      /></label
    ><span class="p-count">{filtered.length} / {records.length}</span>
  </div>

  <div class="record-list">
    {#each filtered as record (record.id)}
      {@const updateIssues = issuesFor("record-update", record.id)}
      {@const shown = shownFor(record)}
      {@const fileIssues = issuesFor("record-file", record.id)}
      <!-- 수정이 거절되면 그 레코드를 펼친 채로 — 접혀 있으면 칸 옆 오류가 보이지 않는다 -->
      {@const refusedHere =
        form?.scope === "record-update" && form?.id === record.id}
      <details
        id={`seminar-record-${record.id}`}
        class="record-card"
        open={refusedHere}
        ontoggle={(event) => {
          if (event.currentTarget.open) opened.add(record.id);
        }}
      >
        <summary
          ><div>
            <span
              >{record.term} · {kindText(record.kind)} · {scheduleLabel(
                record.scheduledAt,
              )}</span
            ><strong>{record.title}</strong>
          </div>
          <small class="p-error"
            >{record.speakerLine || "발표자 미지정"} · 파일 {record.files
              .length}개</small
          ></summary
        >
        <!-- 편집 폼은 처음 펼칠 때 만든다 — 닫힌 레코드마다 폼 전체를 그리면
             레코드 수만큼 화면이 무거워진다 -->
        {#if refusedHere || opened.has(record.id)}
          <div class="record-body">
            <form method="POST" action="?/update" class="record-form">
              <input type="hidden" name="id" value={record.id} />
              <div class="field-grid">
                <label class="p-control title-field"
                  ><span class="p-label">제목</span><input
                    class="p-input p-input--sm"
                    name="title"
                    value={shown.title}
                    aria-invalid={!!updateIssues.title}
                  />{#if updateIssues.title}<small class="p-error"
                      >{updateIssues.title}</small
                    >{/if}</label
                ><label class="p-control"
                  ><span class="p-label">학기</span><input
                    class="p-input p-input--sm"
                    name="semester"
                    value={shown.term}
                    aria-invalid={!!updateIssues.term}
                  />{#if updateIssues.term}<small class="p-error"
                      >{updateIssues.term}</small
                    >{/if}</label
                ><label class="p-control"
                  ><span class="p-label">구분</span><select
                    class="p-select p-select--sm"
                    name="kind"
                    aria-invalid={!!updateIssues.kind}
                    ><option value="regular" selected={shown.kind === "regular"}
                      >정기</option
                    ><option
                      value="irregular"
                      selected={shown.kind === "irregular"}>비정기</option
                    ><option value="" selected={shown.kind === ""}>미상</option
                    ></select
                  >{#if updateIssues.kind}<small class="p-error"
                      >{updateIssues.kind}</small
                    >{/if}</label
                ><label class="p-control"
                  ><span class="p-label">소요 시간(분)</span><input
                    class="p-input p-input--sm"
                    type="number"
                    name="durationMinutes"
                    min="10"
                    max="600"
                    placeholder="미상"
                    value={shown.durationMinutes}
                    aria-invalid={!!updateIssues.durationMinutes}
                  />{#if updateIssues.durationMinutes}<small class="p-error"
                      >{updateIssues.durationMinutes}</small
                    >{/if}</label
                ><label class="p-control"
                  ><span class="p-label">선호 시점 (신청자 제출)</span><input
                    class="p-input p-input--sm"
                    value={record.preferredTiming || "미선택"}
                    readonly
                  /></label
                ><label class="p-control wide"
                  ><span class="p-label">설명</span><textarea
                    class="p-textarea"
                    name="description"
                    rows="3"
                    aria-invalid={!!updateIssues.description}
                    >{shown.description}</textarea
                  >{#if updateIssues.description}<small class="p-error"
                      >{updateIssues.description}</small
                    >{/if}</label
                ><label class="p-control wide"
                  ><span class="p-label">선수지식</span><input
                    class="p-input p-input--sm"
                    name="prerequisites"
                    value={shown.prerequisites}
                    aria-invalid={!!updateIssues.prerequisites}
                  />{#if updateIssues.prerequisites}<small class="p-error"
                      >{updateIssues.prerequisites}</small
                    >{/if}</label
                >
              </div>
              <SeminarVideoRows
                videos={shown.videos}
                issue={updateIssues.videos}
              />
              <fieldset class="member-picker">
                <legend class="p-label">발표자</legend>
                <SpeakerFields
                  presenters={shown.presenters}
                  externals={shown.externals}
                  issues={updateIssues}
                />
              </fieldset>
              <div class="p-actions">
                <button class="p-btn p-btn--primary p-btn--sm" type="submit"
                  >기본 정보 수정</button
                >
              </div>
            </form>

            <section class="file-section">
              <h3 class="p-label">강의 자료·사진</h3>
              {#if record.files.length}<ul>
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
                        <input
                          type="hidden"
                          name="id"
                          value={record.id}
                        /><input
                          type="hidden"
                          name="s3Key"
                          value={file.id}
                        /><input
                          type="hidden"
                          name="field"
                          value={file.kind === "pdf" ? "materials" : "photos"}
                        /><button
                          class="p-btn p-btn--danger p-btn--sm"
                          type="submit">제거</button
                        >
                      </form>
                    </li>{/each}
                </ul>{/if}
              <AdminDirectUploadForm
                recordId={record.id}
                action="?/addFile"
                inputName="file"
                label="PDF {uploadLimitMb(
                  'seminar-material',
                )}MB 이하 · 이미지 {uploadLimitMb('seminar-photo')}MB 이하"
                imagePurpose="seminar-photo"
                documentPurpose="seminar-material"
                issue={fileIssues.file}
                buttonLabel="파일 등록"
              />
            </section>

            <form
              method="POST"
              action="?/delete"
              class="record-delete"
              onsubmit={(event) => {
                if (!confirm(`'${record.title}' 세미나 레코드를 삭제할까요?`))
                  event.preventDefault();
              }}
            >
              <input type="hidden" name="id" value={record.id} /><span
                >{record.activityId || record.eventId
                  ? "연결된 활동·이벤트가 있어 삭제 불가"
                  : "삭제 시 공개 아카이브에서도 제거"}</span
              ><button
                class="p-btn p-btn--danger p-btn--sm"
                type="submit"
                disabled={!!record.activityId || !!record.eventId}
                >레코드 삭제</button
              >
            </form>
          </div>
        {/if}
      </details>
    {:else}<p class="p-empty">
        검색 조건에 맞는 세미나 레코드가 없습니다.
      </p>{/each}
  </div>
</section>

<style>
  .seminar-records {
    min-width: 0;
  }
  .records-heading {
    margin: 0;
    font-family: var(--font-serif);
    font-size: clamp(1.375rem, 1.1rem + 1vw, 1.75rem);
    font-weight: 600;
    line-height: 1.4;
  }
  .records-no {
    margin-right: 12px;
    font-family: var(--font-mono);
    font-size: 0.58em;
    font-weight: 400;
    color: var(--section-no);
    vertical-align: 0.1em;
  }
  .status-line {
    margin-bottom: 12px;
  }
  .create-record {
    padding-block: 4px;
    border-top: 2px solid var(--rule-strong);
  }
  .record-form,
  .record-body {
    display: grid;
    gap: 16px;
    min-width: 0;
  }
  .create-record > .record-form {
    padding-bottom: 20px;
  }
  .field-grid {
    container-type: inline-size;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 7rem 8rem 8rem;
    gap: 12px 16px;
  }
  .field-grid .wide {
    grid-column: 1 / -1;
  }
  .member-picker {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .member-picker legend {
    float: left;
    width: 100%;
    padding: 0;
  }
  .create-submit {
    justify-self: start;
  }
  .record-tools {
    align-items: end;
    border-top: 1px solid var(--rule);
  }
  .record-tools label {
    flex: 1 1 16rem;
  }
  .record-list {
    border-bottom: 1px solid var(--rule);
  }
  .record-card {
    border-top: 1px solid var(--rule);
  }
  .record-list > .record-card:first-child {
    border-top: 2px solid var(--rule-strong);
  }
  .record-card > summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 16px;
    min-height: var(--touch);
    padding: 12px 0;
    cursor: pointer;
  }
  .record-card summary div {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .record-card summary span,
  .record-card summary small {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .record-card summary strong {
    font-family: var(--font-serif);
    font-size: 1rem;
    font-weight: 600;
    color: var(--ink);
  }
  .record-body {
    padding: 4px 0 22px;
  }
  .file-section {
    padding-top: 12px;
    border-top: 1px solid var(--rule-row);
  }
  .file-section h3 {
    margin: 0 0 6px;
  }
  .file-section ul {
    margin: 0 0 12px;
    padding: 0;
    list-style: none;
  }
  .file-section li,
  .record-delete {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
  }
  .file-section li {
    padding: 6px 0;
    border-bottom: 1px solid var(--rule-row);
  }
  .file-section li div {
    display: grid;
    min-width: 0;
    font-family: var(--font-sans);
  }
  .file-section li strong {
    font-size: 0.875rem;
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  .file-section li span,
  .record-delete span {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .record-delete {
    padding-top: 12px;
    border-top: 1px solid var(--rule-row);
  }
  @container (max-width: 640px) {
    .field-grid {
      grid-template-columns: 1fr 1fr;
    }
    .field-grid .title-field {
      grid-column: 1 / -1;
    }
  }
  @container (max-width: 400px) {
    .field-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
