<script lang="ts">
  import { untrack } from "svelte";
  import { SEMINAR_VIDEO_LIMITS } from "$lib/domain/seminar-videos";

  /**
   * 세미나 기록 편집기의 영상 링크 행 — `videoUrl`·`videoTitle`을 같은 순서로
   * 보내고, `videosSent` 표식으로 "이 폼은 영상 칸을 보냈다"를 알린다(빈 목록도
   * 의미가 있다: 전부 지운 것). 규칙은 domain/seminar-videos.ts.
   */
  let {
    videos = [],
    issue = "",
  }: { videos?: { url: string; title: string }[]; issue?: string } = $props();

  let rows = $state(
    untrack(() => videos.map((v) => ({ url: v.url, title: v.title }))),
  );
  const full = $derived(rows.length >= SEMINAR_VIDEO_LIMITS.count);
</script>

<fieldset class="video-rows">
  <legend class="p-label">영상 링크</legend>
  <input type="hidden" name="videosSent" value="1" />
  {#each rows as row, i (i)}
    <div class="video-row">
      <input
        class="p-input p-input--sm"
        name="videoUrl"
        type="url"
        placeholder="https://www.youtube.com/watch?v=…"
        maxlength={SEMINAR_VIDEO_LIMITS.url}
        aria-label={`영상 ${i + 1} 링크`}
        bind:value={row.url}
      />
      <input
        class="p-input p-input--sm"
        name="videoTitle"
        placeholder="제목 (선택)"
        maxlength={SEMINAR_VIDEO_LIMITS.title}
        aria-label={`영상 ${i + 1} 제목`}
        bind:value={row.title}
      />
      <button
        type="button"
        class="p-btn p-btn--sm"
        aria-label={`영상 ${i + 1} 삭제`}
        onclick={() => rows.splice(i, 1)}>삭제</button
      >
    </div>
  {:else}
    <p class="empty-line">등록된 영상이 없습니다.</p>
  {/each}
  <button
    type="button"
    class="p-btn p-btn--sm add-video"
    disabled={full}
    onclick={() => rows.push({ url: "", title: "" })}
    >{full ? `최대 ${SEMINAR_VIDEO_LIMITS.count}개` : "+ 영상 추가"}</button
  >
  {#if issue}<small class="p-error field-error" role="alert">{issue}</small
    >{/if}
</fieldset>

<style>
  .video-rows {
    display: grid;
    gap: 8px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    float: left;
    width: 100%;
    margin-bottom: 6px;
    padding: 0;
  }
  .video-row {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) auto;
    gap: 8px;
  }
  .empty-line {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--meta);
  }
  .add-video {
    justify-self: start;
  }
  @media (max-width: 560px) {
    .video-row {
      grid-template-columns: 1fr;
    }
  }
</style>
