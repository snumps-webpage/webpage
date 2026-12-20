<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import { formatKstMediumDate } from "$lib/domain/date-format";
  import { thumbSrcset } from "$lib/image";
  let { data } = $props();

  const categoryLabel = {
    seminar: "세미나",
    study: "스터디",
    dinner: "회식",
  } as const;
  function dateLabel(value: string | null) {
    // A record with no derivable date says so; it used to say 1970-01-01.
    if (!value) return "날짜 미상";
    // value may be a full ISO datetime, a bare date, or a bare year.
    const parsed = new Date(
      value.includes("T") ? value : `${value}T00:00:00+09:00`,
    );
    if (Number.isNaN(parsed.getTime())) return value;
    return formatKstMediumDate(parsed);
  }
</script>

<svelte:head
  ><title>활동 갤러리 · SNUMPS 아카이브</title><meta
    name="description"
    content="SNUMPS 세미나, 스터디, 회식의 공개 활동 사진입니다."
  /></svelte:head
>

<PublicPage title="활동 갤러리" meta="아카이브 · 그림" section="archive">
  {#snippet lead()}
    <p>
      공개된 활동 사진입니다. 사진을 누르면 원본을 새 창에서 볼 수 있습니다.
    </p>
  {/snippet}
  {#if data.dataAvailable}
    {#if data.gallery.length}
      <div class="gallery-grid">
        {#each data.gallery as item, index (item.id)}
          <figure>
            {#if item.thumbnailUrl && item.displayUrl}
              <a
                href={item.displayUrl}
                target="_blank"
                rel="noopener noreferrer"
                ><img
                  src={item.thumbnailUrl}
                  srcset={thumbSrcset(item.displayUrl)}
                  sizes="(max-width: 460px) 100vw, (max-width: 720px) 50vw, 33vw"
                  alt={item.alt}
                  loading="lazy"
                  decoding="async"
                /></a
              >
            {:else}
              <div
                class="image-pending"
                role="img"
                aria-label={`${item.alt} — 이미지 원본 연결 대기`}
              >
                <small>이미지 원본 대기</small>
              </div>
            {/if}
            <figcaption>
              <span class="fig-no">그림 {index + 1}</span>
              <span class="fig-meta"
                >{categoryLabel[item.category]} · {dateLabel(item.date)}</span
              >
              <strong>{item.title}</strong>
            </figcaption>
          </figure>
        {/each}
      </div>
    {:else}
      <p class="empty">공개된 갤러리 자료가 없습니다.</p>
    {/if}
  {:else}
    <Notice tone="error" role="alert"
      >사진을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</Notice
    >
  {/if}
</PublicPage>

<style>
  .gallery-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 36px 28px;
  }
  figure {
    min-width: 0;
    margin: 0;
  }
  figure a {
    display: block;
  }
  figure img,
  .image-pending {
    display: block;
    width: 100%;
    max-width: 100%;
    aspect-ratio: 4 / 3;
    object-fit: cover;
    background: var(--paper-raised);
  }
  .image-pending {
    display: grid;
    place-items: center;
    border: 1px dashed var(--rule-button);
    color: var(--meta);
    font-family: var(--font-sans);
  }
  figcaption {
    display: grid;
    gap: 2px;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
    margin-top: 10px;
  }
  .fig-no,
  .fig-meta {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .fig-no {
    color: var(--section-no);
  }
  figcaption strong {
    font-size: var(--text-ui);
    font-weight: 600;
    line-height: 1.5;
  }
  .empty {
    margin: 0;
    padding: 28px 0;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
    font-family: var(--font-sans);
    color: var(--meta);
    text-align: center;
  }
  @container (max-width: 719px) {
    .gallery-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @container (max-width: 459px) {
    .gallery-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
