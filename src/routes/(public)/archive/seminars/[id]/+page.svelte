<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import { formatArchiveTerm } from "$lib/domain/public-content";
  import { formatKstSchedule } from "$lib/domain/date-format";
  import { thumbSrcset, thumbUrl } from "$lib/image";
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
    return formatKstSchedule(value, {
      includeYear: true,
      includeTime: timeKnown,
    });
  }
</script>

<svelte:head>
  <title>{seminar?.title ?? "세미나 기록"} · SNUMPS</title>
</svelte:head>

<PublicPage
  title={seminar?.title ?? "세미나 기록"}
  meta={seminar
    ? `세미나 기록 · ${formatArchiveTerm(seminar.semester)}${speakers ? ` · ${speakers}` : ""}`
    : "세미나 기록"}
  section="archive"
>
  {#if seminar}
    <Golden asideLabel="세미나 정보" asideFirst>
      <section class="record-section" aria-labelledby="s-overview">
        <SectionHeading number="§1" id="s-overview">개요</SectionHeading>
        <p class="description">{seminar.description}</p>
        {#if invited.length}
          <SectionHeading level={3} number="1.1">초청 연사 소개</SectionHeading>
          <dl class="speaker-bios">
            {#each invited as speaker, i (i)}
              <dt>{externalLabel(speaker)}</dt>
              <dd>{speaker.bio}</dd>
            {/each}
          </dl>
        {/if}
      </section>
      <section class="record-section" aria-labelledby="s-files">
        <SectionHeading number="§2" id="s-files">공개 자료</SectionHeading>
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
          <p class="none">등록된 공개 자료가 없습니다.</p>
        {/if}
      </section>
      {#if seminar.photos.length}
        <section class="record-section" aria-labelledby="s-photos">
          <SectionHeading number="§3" id="s-photos">활동 사진</SectionHeading>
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
      <p class="back">
        <a class="p-more" href="/archive/seminars">← 세미나 목록</a>
      </p>

      {#snippet aside()}
        <dl class="metadata">
          <dt>학기</dt>
          <dd>{formatArchiveTerm(seminar.semester)}</dd>
          <dt>발표자</dt>
          <dd>{speakers || "기록 없음"}</dd>
          <dt>일시</dt>
          <dd>{dateTimeLabel(seminar.scheduledAt, seminar.startTimeKnown)}</dd>
          <dt>소요 시간</dt>
          <dd>{seminar.duration || "기록 없음"}</dd>
          <dt>선수지식</dt>
          <dd>{seminar.prerequisites || "기록 없음"}</dd>
        </dl>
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
      {/snippet}
    </Golden>
  {:else}
    <Notice tone="error" role="alert"
      >기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</Notice
    >
  {/if}
</PublicPage>

<style>
  .record-section + .record-section {
    margin-top: 40px;
  }
  .description {
    margin: 12px 0 0;
    font-size: var(--text-body);
    line-height: var(--leading-read);
    overflow-wrap: anywhere;
  }
  .speaker-bios {
    margin: 8px 0 0;
  }
  .speaker-bios dt {
    margin-top: 12px;
    font-weight: 600;
  }
  .speaker-bios dd {
    margin: 4px 0 0;
    line-height: 1.85;
    color: var(--ink-2);
    white-space: pre-line;
  }
  .record-section :global(h3) {
    margin-top: 24px;
  }
  .file-list {
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--rule);
    font-family: var(--font-sans);
  }
  .file-list li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 16px;
    padding: 10px 0;
    border-bottom: 1px solid var(--rule);
  }
  .file-list a {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .file-list span {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .none {
    margin: 12px 0 0;
    font-family: var(--font-sans);
    color: var(--meta);
  }
  .photo-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
    margin-top: 12px;
  }
  .photo-grid img {
    display: block;
    width: 100%;
    aspect-ratio: 4 / 3;
    object-fit: cover;
  }
  .back {
    margin: 32px 0 0;
  }
  .metadata {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 6px 14px;
    margin: 0;
  }
  .metadata dt {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
    line-height: 1.9;
  }
  .metadata dd {
    margin: 0;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  .poster-figure {
    display: block;
    margin-top: 20px;
  }
  .poster-figure img {
    display: block;
    width: 100%;
    max-width: 320px;
    border: 1px solid var(--rule);
  }
  @container (max-width: 559px) {
    .photo-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
