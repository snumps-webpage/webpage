<script lang="ts">
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import AdminDirectUploadForm from "$lib/components/admin/AdminDirectUploadForm.svelte";
  import { uploadLimitMb } from "$lib/domain/uploads";

  let { data, form } = $props();
  let query = $state("");
  const records = $derived.by(() => {
    const normalized = query.trim().toLocaleLowerCase("ko-KR");
    return data.gallery.filter(
      (record) =>
        !normalized ||
        [record.title, record.year, record.date].some((value) =>
          value.toLocaleLowerCase("ko-KR").includes(normalized),
        ),
    );
  });
  const messages: Record<string, string> = {
    galleryCreated: "갤러리 기록을 생성했습니다.",
    galleryUpdated: "갤러리 메타데이터를 수정했습니다.",
    galleryPhotoAdded: "사진 원본 메타데이터를 등록했습니다.",
    galleryPhotoRemoved: "사진 연결을 제거했습니다.",
    galleryDeleted: "갤러리 기록을 삭제했습니다.",
  };
</script>

<svelte:head><title>갤러리 관리 · SNUMPS 관리자</title></svelte:head>

<article class="gallery-admin">
  <PageHead title="갤러리 관리" meta="관리 · 갤러리 · {data.gallery.length}건">
    {#snippet lead()}
      <p>
        운영에서는 원본을 presigned PUT으로 스토리지에 직접 업로드하고, 등록 후
        400px 썸네일과 1200px 표시본을 생성합니다. 현재 로컬 프리뷰는 파일
        검증과 메타데이터 등록까지 재현합니다.
      </p>
    {/snippet}
  </PageHead>

  <div class="p-body p-sections">
    {#if (form?.success && form.operation) || form?.error}
      <div class="results">
        {#if form?.success && form.operation}<p
            class="p-status p-status--success"
            role="status"
          >
            {messages[form.operation as string]}
          </p>{/if}
        {#if form?.error}<p class="p-status p-status--error" role="alert">
            {form.error === "VALIDATION_FAILED" && form.issues
              ? `저장하지 않았습니다 — ${Object.values(form.issues).join(" · ")}`
              : (form.message ?? "갤러리 기록을 처리하지 못했습니다.")}
          </p>{/if}
      </div>
    {/if}

    <section aria-labelledby="gallery-create-heading">
      <div class="p-section-head">
        <SectionHeading number="§1" id="gallery-create-heading"
          >새 갤러리 기록</SectionHeading
        >
      </div>
      <form method="POST" action="?/create" class="record-form">
        <label class="p-control"
          ><span class="p-label">연도</span><input
            class="p-input"
            name="year"
            placeholder="2026"
          /></label
        >
        <label class="p-control alt-field"
          ><span class="p-label">연결 활동 (회식)</span><select
            class="p-select"
            name="activityId"
            ><option value="">연결 안 함</option
            >{#each data.activities as activity (activity.id)}<option
                value={activity.id}>{activity.date} · {activity.title}</option
              >{/each}</select
          ></label
        >
        <button class="p-btn p-btn--primary" type="submit">기록 생성</button>
      </form>
    </section>

    <section aria-labelledby="gallery-index-heading">
      <div class="p-section-head section-title">
        <SectionHeading number="§2" id="gallery-index-heading"
          >갤러리 레코드</SectionHeading
        >
        <label class="p-control search"
          ><span class="p-label">검색</span><input
            class="p-input"
            type="search"
            bind:value={query}
            placeholder="제목, 연도 또는 날짜"
          /></label
        >
      </div>
      <div class="gallery-records">
        {#each records as record (record.id)}
          <article class="p-record gallery-card">
            <div class="p-record__head">
              <div>
                <p class="p-meta">{record.date} · 회식</p>
                <h3 class="p-record__title">{record.title}</h3>
              </div>
              <span
                class="p-tag"
                class:p-tag--accent={record.photos.length > 0}
                class:p-tag--muted={record.photos.length === 0}
                >{record.photos.length
                  ? `원본 ${record.photos.length}장`
                  : "원본 없음"}</span
              >
            </div>
            <form method="POST" action="?/update" class="record-form">
              <input type="hidden" name="id" value={record.id} /><label
                class="p-control"
                ><span class="p-label">연도</span><input
                  class="p-input"
                  name="year"
                  value={record.year}
                /></label
              ><label class="p-control alt-field"
                ><span class="p-label">연결 활동 (회식)</span><select
                  class="p-select"
                  name="activityId"
                  ><option value="">연결 안 함</option
                  >{#each data.activities as activity (activity.id)}<option
                      value={activity.id}
                      selected={record.activityId === activity.id}
                      >{activity.date} · {activity.title}</option
                    >{/each}</select
                ></label
              ><button class="p-btn" type="submit">정보 수정</button>
            </form>
            <div class="asset-row">
              {#each record.photos as photo (photo.s3Key)}
                <div class="photo-line">
                  <div class="file-meta">
                    <strong>{photo.name}</strong><small
                      >프리뷰에서는 CDN 파생본을 생성하지 않습니다.</small
                    >
                  </div>
                  <form
                    method="POST"
                    action="?/removePhoto"
                    onsubmit={(event) => {
                      if (
                        !confirm(
                          "이 사진을 삭제합니다. 기록에서 빠지고 저장소에서도 지워집니다. (백업 사본은 남습니다)",
                        )
                      )
                        event.preventDefault();
                    }}
                  >
                    <input type="hidden" name="id" value={record.id} /><input
                      type="hidden"
                      name="s3Key"
                      value={photo.s3Key}
                    /><button
                      class="p-btn p-btn--sm p-btn--danger"
                      type="submit">사진 제거</button
                    >
                  </form>
                </div>
              {/each}
              <AdminDirectUploadForm
                recordId={record.id}
                action="?/addPhoto"
                inputName="photo"
                label="사진 원본 · JPEG/PNG/WebP · 최대 {uploadLimitMb(
                  'gallery-photo',
                )}MB"
                imagePurpose="gallery-photo"
                buttonLabel="사진 등록"
              />
            </div>
            <form
              method="POST"
              action="?/delete"
              class="record-delete"
              onsubmit={(event) => {
                if (!confirm(`'${record.title}' 갤러리 기록을 삭제할까요?`))
                  event.preventDefault();
              }}
            >
              <input type="hidden" name="id" value={record.id} /><span
                class="p-hint"
                >기록을 삭제하면 공개 갤러리에서도 즉시 사라집니다.</span
              ><button class="p-btn p-btn--sm p-btn--danger" type="submit"
                >기록 삭제</button
              >
            </form>
          </article>
        {:else}<p class="p-empty">
            검색 조건에 맞는 갤러리 기록이 없습니다.
          </p>{/each}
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
    width: min(100%, 24rem);
  }
  .record-form {
    display: grid;
    grid-template-columns: 9rem minmax(0, 1.2fr) auto;
    gap: 12px;
    align-items: end;
    min-width: 0;
  }
  .gallery-card .record-form {
    margin-top: 14px;
  }
  .gallery-records {
    min-width: 0;
  }
  .asset-row {
    display: grid;
    gap: 12px;
    margin-top: 16px;
    padding-left: 16px;
    border-left: 2px solid var(--rule);
  }
  .photo-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--rule-row);
  }
  .photo-line form {
    margin: 0;
  }
  .file-meta {
    display: grid;
    min-width: 0;
    font-family: var(--font-sans);
  }
  .file-meta strong {
    font-size: 0.875rem;
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  .file-meta small {
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .record-delete {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--rule);
  }
  .data-freshness {
    text-align: right;
  }
  @media (max-width: 920px) {
    .record-form {
      grid-template-columns: 1fr 1fr;
    }
    .record-form .alt-field {
      grid-column: 1 / -1;
    }
  }
  @media (max-width: 580px) {
    .record-form {
      grid-template-columns: 1fr;
    }
    .record-form .alt-field {
      grid-column: auto;
    }
    .section-title,
    .photo-line,
    .record-delete {
      align-items: stretch;
      flex-direction: column;
    }
    .section-title .search {
      width: 100%;
    }
    .asset-row {
      padding-left: 10px;
    }
    .asset-row .p-btn,
    .record-delete .p-btn {
      width: 100%;
    }
  }
</style>
