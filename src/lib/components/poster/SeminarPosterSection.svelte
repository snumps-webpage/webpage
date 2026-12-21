<script lang="ts">
  import SeminarPosterDownloadPanel from "./SeminarPosterDownloadPanel.svelte";
  import PosterUploadField from "./PosterUploadField.svelte";
  let {
    seminarTitle = "",
    seminarDescription = "",
    seminarPrerequisites = "",
    /** domain/speakers.ts speakerShortLine — 비어 있으면 "미정" */
    speakerLabel = "",
    uploading = $bindable(false),
  } = $props();

  // 포스터 방식: 자동 생성 미리보기 vs 직접 업로드(PNG/JPEG)
  let posterMode = $state<"auto" | "upload">("auto");

  let posterDateInput = $state("");
  let posterPlaceInput = $state("");
  let posterHelperOpen = $state(false);

  let posterTitle = $derived(
    seminarTitle.trim() || "세미나 제목을 입력해 주세요",
  );
  let posterAbstract = $derived(
    seminarDescription.trim() ||
      "세미나 설명을 입력하면 포스터 소개 문구가 자동 반영됩니다.",
  );
  let posterPrerequisite = $derived(seminarPrerequisites.trim() || "없음");
  let posterDate = $derived(posterDateInput.trim() || "추후 공지");
  let posterPlace = $derived(posterPlaceInput.trim() || "추후 공지");
  let posterSpeaker = $derived(`발표: ${speakerLabel || "미정"}`);
</script>

<div class="poster-logic-container">
  <div class="mode-toggle" role="radiogroup" aria-label="포스터 방식">
    <button
      type="button"
      class="p-btn p-btn--sm"
      disabled={uploading}
      class:active={posterMode === "auto"}
      aria-pressed={posterMode === "auto"}
      onclick={() => (posterMode = "auto")}>자동 생성</button
    >
    <button
      type="button"
      class="p-btn p-btn--sm"
      disabled={uploading}
      class:active={posterMode === "upload"}
      aria-pressed={posterMode === "upload"}
      onclick={() => (posterMode = "upload")}>직접 업로드 (PNG/JPEG)</button
    >
  </div>

  {#if posterMode === "upload"}
    <div class="poster-upload-wrap">
      <PosterUploadField bind:uploading />
      <p class="p-hint">
        직접 올린 포스터는 승인 후 세미나에 사용됩니다. 자동 생성 포스터 대신
        쓰입니다.
      </p>
    </div>
  {:else}
    <div class="label-row">
      <span class="p-label">포스터 미리보기 도움말 (Poster Helper)</span>
      <button
        type="button"
        class="p-btn p-btn--sm p-btn--quiet"
        aria-expanded={posterHelperOpen}
        onclick={() => (posterHelperOpen = !posterHelperOpen)}
      >
        {posterHelperOpen ? "도움말 닫기" : "도움말 열기"}
      </button>
    </div>

    {#if posterHelperOpen}
      <div class="poster-inputs">
        <div>
          <label for="p-date" class="p-label"
            >포스터용 날짜 (예: 3월 15일 18:00)</label
          >
          <input
            class="p-input"
            type="text"
            id="p-date"
            bind:value={posterDateInput}
            placeholder="추후 공지"
          />
        </div>
        <div>
          <label for="p-place" class="p-label"
            >포스터용 장소 (예: 27동 204호)</label
          >
          <input
            class="p-input"
            type="text"
            id="p-place"
            bind:value={posterPlaceInput}
            placeholder="추후 공지"
          />
        </div>
        <p class="p-hint wide">
          이 정보는 포스터 생성에만 사용되며 신청서에는 포함되지 않습니다.
        </p>
      </div>
    {/if}

    <SeminarPosterDownloadPanel
      title={posterTitle}
      speaker={posterSpeaker}
      abstract={posterAbstract}
      date={posterDate}
      place={posterPlace}
      prerequisite={posterPrerequisite}
    />
  {/if}
</div>

<style>
  .poster-logic-container {
    display: grid;
    gap: 16px;
  }
  .mode-toggle {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .mode-toggle .active {
    border-color: var(--accent);
    color: var(--accent);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .poster-upload-wrap {
    display: grid;
    gap: 8px;
    padding: 16px 0 0;
    border-top: 1px solid var(--rule);
  }
  .label-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 12px;
  }
  .label-row .p-label {
    margin: 0;
  }
  .poster-inputs {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    gap: 16px 20px;
    padding: 16px 0 16px 14px;
    border-left: 2px solid var(--rule);
  }
  .poster-inputs .wide {
    grid-column: 1 / -1;
    margin: 0;
  }
</style>
