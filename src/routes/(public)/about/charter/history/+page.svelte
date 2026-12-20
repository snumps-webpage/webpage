<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import DataTable from "$lib/components/paper/DataTable.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import type { TableColumn } from "$lib/components/paper/types";
  import { dateText } from "$lib/charter-view";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const STATE_LABEL = { current: "현행", scheduled: "시행 예정", past: "" };
  const columns: TableColumn[] = [
    { id: "title", label: "개정명", hideLabel: true },
    { id: "kind", label: "종류" },
    { id: "promulgated", label: "공포일", mono: true },
    { id: "effective", label: "시행일", mono: true },
  ];
</script>

<svelte:head
  ><title>회칙 개정 이력 · 서울대학교 수학문제연구회</title><meta
    name="description"
    content="서울대학교 수학문제연구회(SNUMPS) 회칙·세칙의 개정 목록입니다."
  /></svelte:head
>

<PublicPage title="회칙 개정 이력" meta="회칙 · 개정 목록" section="about">
  {#snippet lead()}
    <p>
      최근 개정부터 보입니다. 개정명을 누르면 공포문과 신구조문대비표를, 최초
      판을 누르면 그 판의 전문을 봅니다. <a href="/about/charter">현행 회칙</a>
    </p>
  {/snippet}

  {#if data.entries.length === 0}
    <Notice>공포된 판이 없습니다.</Notice>
  {:else}
    <DataTable
      {columns}
      rows={data.entries}
      rowId={(e) => e.id}
      number={1}
      caption="회칙·세칙 개정 목록"
      class="history-table"
    >
      {#snippet cell(e, col)}
        {#if col.id === "title"}
          <a class="entry-title" href={e.href}>{e.title}</a>
          {#if STATE_LABEL[e.state]}<Tag
              tone={e.state === "current" ? "accent" : "muted"}
              >{STATE_LABEL[e.state]}</Tag
            >{/if}
          {#if e.documents.length > 1 || (e.documents.length === 1 && e.documents[0] !== "회칙")}
            <span class="docs">{e.documents.join(" · ")}</span>
          {/if}
        {:else if col.id === "kind"}{e.kindLabel}{:else if col.id === "promulgated"}<span
            class:missing={!e.promulgatedAt}>{dateText(e.promulgatedAt)}</span
          >{:else}<span class:missing={!e.effectiveAt}
            >{dateText(e.effectiveAt)}</span
          >{/if}
      {/snippet}
    </DataTable>
  {/if}
</PublicPage>

<style>
  .entry-title {
    margin-right: 6px;
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    font-weight: 600;
  }
  .missing {
    color: var(--meta);
    font-family: var(--font-sans);
  }
  .docs {
    display: block;
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  :global(.history-table td) {
    white-space: nowrap;
  }
  :global(.history-table td:first-child) {
    white-space: normal;
  }
</style>
