<script lang="ts">
  import {
    filterPublicIndex,
    type PublicIndexItem,
  } from "$lib/domain/public-content";

  let {
    items,
    searchLabel = "기록 검색",
    emptyLabel = "해당하는 공개 기록이 없습니다.",
  }: {
    items: PublicIndexItem[];
    searchLabel?: string;
    emptyLabel?: string;
  } = $props();

  let query = $state("");
  const filtered = $derived(filterPublicIndex(items, query));
  // external links open in a new tab; the scheme is case-insensitive
  const isExternal = (href: string) => /^https?:/i.test(href);
</script>

<section class="index-tools">
  <label class="p-label" for="public-index-search">{searchLabel}</label>
  <div class="search-row">
    <input
      id="public-index-search"
      class="p-input"
      type="search"
      bind:value={query}
      placeholder="제목, 학기, 이름 또는 핵심어"
    />
    <span class="count" aria-live="polite"
      >{filtered.length} / {items.length}</span
    >
  </div>
</section>

<ol class="index-list">
  {#each filtered as item, index (item.id)}
    <li class="index-entry">
      <span class="entry-number">{String(index + 1).padStart(2, "0")}</span>
      <div class="entry-body">
        <p class="eyebrow">{item.eyebrow}</p>
        <h2>
          {#if item.href}
            <a
              href={item.href}
              target={isExternal(item.href) ? "_blank" : undefined}
              rel={isExternal(item.href) ? "noopener noreferrer" : undefined}
              >{item.title}</a
            >
          {:else}
            {item.title}
          {/if}
        </h2>
        {#if item.description}<p class="description">{item.description}</p>{/if}
        {#if item.metadata.some(Boolean)}
          <ul class="metadata">
            <!-- 표시용 문자열 목록 — 값을 키로 쓰면 실데이터의 빈/중복 문자열에서
                 each_key_duplicate로 클라이언트 전체가 죽는다. 재정렬이 없는 파생 목록이라
                 인덱스 키는 비키 each와 의미가 같고, require-each-key도 만족한다. -->
            {#each item.metadata.filter(Boolean) as value, i (i)}<li>
                {value}
              </li>{/each}
          </ul>
        {/if}
      </div>
    </li>
  {:else}
    <li class="empty">{emptyLabel}</li>
  {/each}
</ol>

<style>
  .index-tools {
    margin-bottom: 20px;
  }
  .search-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .search-row input {
    flex: 1 1 auto;
    min-width: 0;
    max-width: 28rem;
  }
  .count {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--meta);
    white-space: nowrap;
  }
  .index-list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
  }
  .index-entry {
    display: grid;
    grid-template-columns: 3rem minmax(0, 1fr);
    gap: 0 16px;
    padding: 20px 0;
    border-bottom: 1px solid var(--rule-row);
  }
  .index-entry:last-child {
    border-bottom: 0;
  }
  .entry-number {
    padding-top: 2px;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--section-no);
  }
  .entry-body {
    min-width: 0;
  }
  .eyebrow {
    margin: 0 0 6px;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  h2 {
    margin: 0;
    font-size: 1.1875rem;
    font-weight: 600;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  h2 a {
    color: var(--ink);
    text-decoration-color: var(--rule-button);
  }
  h2 a:hover {
    color: var(--accent);
    text-decoration-color: currentColor;
  }
  .description {
    max-width: 42em;
    margin: 8px 0 0;
    font-size: var(--text-ui);
    line-height: 1.8;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  .metadata {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 14px;
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  .empty {
    padding: 28px 0;
    font-family: var(--font-sans);
    color: var(--meta);
    text-align: center;
  }
  @media (max-width: 599px) {
    .index-entry {
      grid-template-columns: 2.25rem minmax(0, 1fr);
      padding: 16px 0;
    }
    h2 {
      font-size: 1.0625rem;
    }
  }
</style>
