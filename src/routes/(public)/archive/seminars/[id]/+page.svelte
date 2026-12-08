<script lang="ts">
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import PublicDirectoryNav from "$lib/components/public/PublicDirectoryNav.svelte";
  import { MANUSCRIPT } from "$lib/constants";
  import { formatArchiveTerm } from "$lib/domain/public-content";
  import { thumbSrcset, thumbUrl } from "$lib/image";
  import { ARCHIVE_NAV } from "$lib/public-navigation";
  import { externalLabel, speakerLine } from "$lib/domain/speakers";

  let { data } = $props();
  const seminar = $derived(data.seminar);
  const speakers = $derived(speakerLine(seminar.speakers));
  const invited = $derived(seminar.speakers.externals.filter((s) => s.bio));
  function safeFileName(url: string): string {
    const raw = url.split("/").pop() ?? url;
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }

  const files = $derived(
    seminar.materials.map((url) => {
      const name = safeFileName(url);
      const extension = name.includes(".")
        ? (name.split(".").pop() ?? "").toLowerCase()
        : "";
      const kind =
        extension === "pdf"
          ? "pdf"
          : ["png", "jpg", "jpeg", "gif", "webp", "avif"].includes(extension)
            ? "image"
            : "link";
      return { id: url, name, url, kind };
    }),
  );

  /**
   * 시각을 모르면 **날짜만** 보여 준다. 이주된 세미나의 원본에는 날짜만 적혀
   * 있어 자정으로 저장되는데, 그것을 "오전 12:00"으로 그리면 화면이 없던
   * 사실을 말하게 된다(실측으로 잡힌 결함).
   */
  function dateTimeLabel(value: string | null, timeKnown = true) {
    if (!value) return "기록 없음";
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "short",
      ...(timeKnown
        ? { hour: "2-digit" as const, minute: "2-digit" as const }
        : {}),
    }).format(new Date(value));
  }
</script>

<svelte:head>
  <title>{seminar?.title ?? "세미나 기록"} · SNUMPS</title>
</svelte:head>

<article class="paper-document detail-paper">
  <ManuscriptHeader
    title={seminar?.title ?? "세미나 기록"}
    subtitle="Seminar Record"
    figure={MANUSCRIPT.FIGURES.ARCHIVE_SEMINARS}
  />
  <PublicDirectoryNav items={[...ARCHIVE_NAV]} label="활동 아카이브 탐색" />

  {#if seminar}
    {#if seminar.posterUrl}
      <a
        href={seminar.posterUrl}
        target="_blank"
        rel="noreferrer"
        class="poster-figure"
      >
        <img
          src={thumbUrl(seminar.posterUrl, 480)}
          srcset={thumbSrcset(seminar.posterUrl)}
          sizes="(max-width: 480px) 100vw, 480px"
          alt="{seminar.title} 포스터"
          loading="lazy"
          decoding="async"
        />
      </a>
    {/if}
    <dl class="metadata-grid">
      <div>
        <dt>학기</dt>
        <dd>{formatArchiveTerm(seminar.semester)}</dd>
      </div>
      <div>
        <dt>발표자</dt>
        <dd>{speakers || "기록 없음"}</dd>
      </div>
      <div>
        <dt>일시</dt>
        <dd>{dateTimeLabel(seminar.scheduledAt, seminar.startTimeKnown)}</dd>
      </div>
      <div>
        <dt>소요 시간</dt>
        <dd>{seminar.duration || "기록 없음"}</dd>
      </div>
      <div>
        <dt>선수지식</dt>
        <dd>{seminar.prerequisites || "기록 없음"}</dd>
      </div>
    </dl>

    <section class="record-section">
      <h2>1. 개요</h2>
      <p>{seminar.description}</p>
      {#if invited.length}
        <h3>초청 연사 소개</h3>
        <dl class="speaker-bios">
          {#each invited as speaker, i (i)}
            <dt>{externalLabel(speaker)}</dt>
            <dd>{speaker.bio}</dd>
          {/each}
        </dl>
      {/if}
    </section>
    <section class="record-section">
      <h2>2. 공개 자료</h2>
      {#if files.length || seminar.videos.length}
        <ul class="file-list">
          {#each files as file (file.id)}
            <li>
              <a href={file.url} target="_blank" rel="noopener noreferrer"
                >{file.name}</a
              ><span>{file.kind}</span>
            </li>
          {/each}
          <!-- 같은 링크가 두 번 적혀도 화면이 죽지 않게 순번을 키로 쓴다 -->
          {#each seminar.videos as video, i (i)}
            <li>
              <a href={video.url} target="_blank" rel="noopener noreferrer"
                >{video.title || `영상 ${i + 1}`}</a
              ><span>영상</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="empty">등록된 공개 자료가 없습니다.</p>
      {/if}
    </section>
    {#if seminar.photos.length}
      <section class="record-section">
        <h2>3. 활동 사진</h2>
        <div class="photo-grid">
          {#each seminar.photos as photo, i (i)}
            <a href={photo} target="_blank" rel="noopener noreferrer">
              <img
                src={thumbUrl(photo, 960)}
                srcset={thumbSrcset(photo)}
                sizes="(max-width: 680px) 100vw, 50vw"
                alt={`${seminar.title} 활동 사진 ${i + 1}`}
                loading="lazy"
                decoding="async"
              />
            </a>
          {/each}
        </div>
      </section>
    {/if}
    <a class="paper-btn" href="/archive/seminars">← 세미나 목록</a>
  {:else}
    <p class="empty">기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
  {/if}
</article>

<style>
  .speaker-bios {
    display: grid;
    gap: 0.35rem;
    margin: 0.4rem 0 0;
  }
  .speaker-bios dt {
    font-weight: 600;
  }
  .speaker-bios dd {
    margin: 0 0 0.6rem;
    white-space: pre-line;
  }
  .poster-figure {
    display: block;
    margin: 0 0 1.4rem;
  }
  .poster-figure img {
    display: block;
    width: 100%;
    max-width: 480px;
    margin: 0 auto;
    border: 1px solid var(--latex-rule);
  }
  .detail-paper {
    width: min(100%, 880px);
  }
  .metadata-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin: 0 0 1.4rem;
    border-top: 2px solid var(--latex-rule);
    border-bottom: 2px solid var(--latex-rule);
  }
  .metadata-grid > div {
    display: grid;
    grid-template-columns: 6rem 1fr;
    padding: 0.62rem 0.7rem;
    border-bottom: 1px solid var(--latex-rule);
  }
  .metadata-grid > div:nth-last-child(-n + 2) {
    border-bottom: 0;
  }
  dt {
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  dd {
    margin: 0;
    font-size: 0.8rem;
  }
  .record-section {
    margin: 1.2rem 0;
    padding-top: 0.8rem;
    border-top: 1px solid var(--latex-rule);
  }
  .record-section h2 {
    margin: 0 0 0.55rem;
    font-size: 1.05rem;
    font-weight: 570;
  }
  .record-section p {
    margin: 0;
    color: var(--latex-muted);
    font-size: 0.86rem;
    line-height: 1.75;
  }
  .file-list {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--latex-rule);
  }
  .file-list li {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.55rem 0.7rem;
    border-bottom: 1px solid var(--latex-rule);
  }
  .file-list li:last-child {
    border-bottom: 0;
  }
  .file-list a {
    color: var(--latex-text);
  }
  .file-list span {
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    text-transform: uppercase;
  }
  .photo-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.8rem;
  }
  .photo-grid img {
    display: block;
    width: 100%;
    aspect-ratio: 4 / 3;
    object-fit: cover;
    border: 1px solid var(--latex-rule);
  }
  @media (max-width: 680px) {
    .photo-grid {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 680px) {
    .metadata-grid {
      grid-template-columns: 1fr;
    }
    .metadata-grid > div,
    .metadata-grid > div:nth-last-child(-n + 2) {
      border-bottom: 1px solid var(--latex-rule);
    }
    .metadata-grid > div:last-child {
      border-bottom: 0;
    }
  }
</style>
