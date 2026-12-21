<script lang="ts">
  import SeminarPoster from "$lib/components/poster/SeminarPoster.svelte";
  type PosterMode = "light" | "dark";

  interface Props {
    title: string;
    abstract: string;
    date: string;
    place: string;
    prerequisite: string;
    speaker: string;
    clubName?: string;
    handle?: string;
  }

  let {
    title,
    abstract,
    date,
    place,
    prerequisite,
    speaker,
    clubName = "서울대학교 수학문제연구회",
    handle = "@SNU_MPS",
  }: Props = $props();

  let posterNode = $state<HTMLElement | null>(null);
  let downloading = $state(false);
  let downloadError = $state("");
  let posterMode = $state<PosterMode>("light");

  function slugify(value: string): string {
    const normalized = value.trim().replace(/\s+/g, "-");
    return (
      normalized.replace(/[^0-9A-Za-z가-힣-]/g, "").slice(0, 80) ||
      "snumps-seminar-poster"
    );
  }

  async function downloadPoster() {
    if (!posterNode || downloading) return;
    downloading = true;
    downloadError = "";

    try {
      const posterRoot = posterNode.querySelector<HTMLElement>(
        '[data-poster-root="seminar"]',
      );
      if (!posterRoot) throw new Error("Poster root not found");

      if (typeof document !== "undefined" && "fonts" in document) {
        await document.fonts.ready;
      }

      const { toPng } = await import("html-to-image");
      const dataUrl = await toPng(posterRoot, {
        cacheBust: true,
        backgroundColor: posterMode === "dark" ? "#121212" : "#f4f4f4",
        pixelRatio: 2,
        // Avoid parsing app-level remote @font-face trees (CMU css imports),
        // which can resolve to route-relative 404 URLs in dev and break capture.
        skipFonts: true,
        fontEmbedCSS: "",
        width: 1080,
        height: 1350,
        canvasWidth: 1080,
        canvasHeight: 1350,
      });

      const anchor = document.createElement("a");
      anchor.href = dataUrl;
      anchor.download = `${slugify(title)}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      console.error("[SeminarPosterDownload] Failed:", error);
      downloadError =
        "포스터 다운로드에 실패했습니다. 잠시 후 다시 시도하거나 브라우저를 새로고침해 주세요.";
    } finally {
      downloading = false;
    }
  }
</script>

<section class="poster-panel">
  <header class="poster-header">
    <div class="poster-header-main">
      <h3 class="poster-title">포스터 미리보기</h3>
      <p class="poster-note">입력한 정보가 즉시 반영됩니다.</p>
    </div>
    <div class="poster-mode" role="group" aria-label="포스터 모드 선택">
      <button
        type="button"
        class="p-btn p-btn--sm mode-btn"
        class:active={posterMode === "light"}
        aria-pressed={posterMode === "light"}
        onclick={() => (posterMode = "light")}
      >
        라이트
      </button>
      <button
        type="button"
        class="p-btn p-btn--sm mode-btn"
        class:active={posterMode === "dark"}
        aria-pressed={posterMode === "dark"}
        onclick={() => (posterMode = "dark")}
      >
        다크
      </button>
    </div>
  </header>

  <div class="poster-frame">
    <div class="poster-scale-wrap">
      <div class="poster-scale">
        <div class="poster-capture" bind:this={posterNode}>
          <SeminarPoster
            {title}
            {abstract}
            {date}
            {place}
            {prerequisite}
            {speaker}
            {clubName}
            {handle}
            mode={posterMode}
          />
        </div>
      </div>
    </div>
  </div>

  <div class="poster-actions">
    <button
      type="button"
      class="p-btn p-btn--primary"
      onclick={downloadPoster}
      disabled={downloading}
    >
      {downloading ? "PNG 생성 중..." : "포스터 PNG 다운로드"}
    </button>
  </div>

  {#if downloadError}
    <p class="p-error" role="alert">{downloadError}</p>
  {/if}
</section>

<style>
  .poster-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
  }

  .poster-title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--ink);
  }

  .poster-note {
    margin: 2px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }

  .poster-mode {
    display: inline-flex;
    gap: 6px;
  }

  .mode-btn.active {
    border-color: var(--accent);
    color: var(--accent);
    box-shadow: inset 0 -2px 0 var(--accent);
  }

  .poster-frame {
    box-sizing: border-box;
    display: block;
    width: fit-content;
    max-width: 100%;
    padding: 10px;
    border: 1px solid var(--rule);
    overflow-x: auto;
    overflow-y: hidden;
  }

  /* The poster image keeps its own colours (SeminarPoster.svelte). */
  .poster-scale-wrap {
    width: calc(1080px * 0.39);
    height: calc(1350px * 0.39);
    margin: 0 auto;
  }

  .poster-scale {
    transform: scale(0.39);
    transform-origin: top left;
    width: 1080px;
    height: 1350px;
  }

  .poster-capture {
    width: 1080px;
    height: 1350px;
  }

  .poster-actions {
    display: flex;
    margin-top: 12px;
  }

  .poster-actions .p-btn {
    min-width: 12.5rem;
  }

  @media (max-width: 640px) {
    .poster-mode {
      width: 100%;
    }

    .mode-btn {
      flex: 1 1 0;
    }

    .poster-scale-wrap {
      width: calc(1080px * 0.27);
      height: calc(1350px * 0.27);
    }

    .poster-scale {
      transform: scale(0.27);
    }

    .poster-actions .p-btn {
      width: 100%;
    }
  }
</style>
