<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import CharterText from "$lib/components/charter/CharterText.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import { dateText } from "$lib/charter-view";
  import type { PageData } from "./$types";

  type Part = { text: string; changed: boolean };
  type Side = { citation: string; title: Part[] | null; text: Part[] };

  let { data }: { data: PageData } = $props();
  const a = $derived(data.amendment);
</script>

<svelte:head
  ><title>{a.title} · 회칙 개정 · 서울대학교 수학문제연구회</title></svelte:head
>

{#snippet runs(
  ps: Part[],
  tag: "ins" | "del",
)}{#each ps as p, i (i)}{#if p.changed}{#if tag === "ins"}<ins>{p.text}</ins
        >{:else}<del>{p.text}</del>{/if}{:else}{p.text}{/if}{/each}{/snippet}

{#snippet side(s: Side | null, tag: "ins" | "del", empty: string)}
  {#if s}
    <span class="cite">{s.citation}</span>{#if s.title}<span class="title"
        >({@render runs(s.title, tag)})</span
      >{/if}
    {#if s.text.length > 0}<span class="text">{@render runs(s.text, tag)}</span
      >{/if}
  {:else}
    <span class="diff-empty">{empty}</span>
  {/if}
{/snippet}

<PublicPage title={a.title} meta="회칙 개정 · 공포문" section="about">
  <Golden
    as="section"
    class="promulgation"
    aria-label="공포문"
    asideLandmark={false}
  >
    <SectionHeading number="§1">공포문</SectionHeading>
    <dl>
      <dt>개정명</dt>
      <dd>{a.title}</dd>
      <dt>종류</dt>
      <dd>{a.kindLabel}</dd>
      <dt>발의 기구</dt>
      <dd class:missing={!a.proposedBy}>{a.proposedBy ?? "기록 없음"}</dd>
      <dt>발의일</dt>
      <dd class="date" class:missing={!a.proposedAt}>
        {dateText(a.proposedAt)}
      </dd>
      <dt>의결일</dt>
      <dd class="date" class:missing={!a.resolvedAt}>
        {dateText(a.resolvedAt)}
      </dd>
      <dt>공포일</dt>
      <dd class="date" class:missing={!a.promulgatedAt}>
        {dateText(a.promulgatedAt)}
      </dd>
      <dt>시행일</dt>
      <dd class="date" class:missing={!a.effectiveAt}>
        {dateText(a.effectiveAt)}
      </dd>
    </dl>
    <SectionHeading level={3} number="1.1">개정 이유</SectionHeading>
    {#if a.reason}
      <p class="reason">{a.reason}</p>
    {:else}
      <p class="reason missing">기록 없음</p>
    {/if}
    {#snippet aside()}
      <p class="aside-links">
        <a href="/about/charter/history">개정 이력</a><br />
        <a href="/about/charter">현행 회칙</a>
      </p>
    {/snippet}
  </Golden>

  {#each data.changes as c, ci (c.editionHref)}
    <section class="comparison">
      <SectionHeading number="§{ci + 2}">
        신구조문대비표{#if data.changes.length > 1 || c.documentTitle !== "회칙"}
          — {c.documentTitle}{/if}
      </SectionHeading>
      <p class="links">
        {#if c.baseEditionHref}<a href={c.baseEditionHref}>개정 전 전문</a
          >&nbsp;·&nbsp;{/if}<a href={c.editionHref}>개정 후 전문</a> ·
        <a href={c.documentHref}>현행 {c.documentTitle}</a>
      </p>

      {#if c.rows.length === 0}
        <p class="links">바뀐 조문이 없습니다.</p>
      {:else}
        <div class="p-table-wrap">
          <table class="p-table diff-table">
            <caption
              ><span class="p-mono">표 {ci + 1}</span> · 신구조문대비표</caption
            >
            <thead>
              <tr>
                <th scope="col">개정 전</th>
                <th scope="col">개정 후</th>
              </tr>
            </thead>
            <tbody>
              {#each c.rows as r (r.id)}
                <tr class={r.status}>
                  <td class="old" data-side="개정 전">
                    {@render side(r.old, "del", "〈신설〉")}
                  </td>
                  <td class="new" data-side="개정 후">
                    {@render side(r.new, "ins", "〈삭제〉")}
                    {#if r.moved}<Tag tone="muted" class="note">이동</Tag>{/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}

      {#if c.renumbered.length > 0}
        <p class="renumbered">
          <span class="note">번호만 바뀜</span>
          {c.renumbered.join(", ")}
        </p>
      {/if}

      {#if c.addendum.length > 0}
        <section class="addendum">
          <SectionHeading size="md">부칙</SectionHeading>
          <CharterText nodes={c.addendum} marks={false} />
        </section>
      {/if}
    </section>
  {/each}

  <p class="back">
    <a class="p-more" href="/about/charter/history">← 개정 이력</a>
  </p>
</PublicPage>

<style>
  dl {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 4px 20px;
    margin: 14px 0 24px;
    padding: 12px 0;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  dt {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    line-height: 1.9;
    color: var(--meta);
  }
  dd {
    margin: 0;
    line-height: 1.9;
  }
  .date {
    font-family: var(--font-mono);
  }
  .missing {
    color: var(--meta);
    font-family: var(--font-sans);
  }
  .reason {
    margin: 8px 0 0;
    line-height: var(--leading-read);
    white-space: pre-line;
  }
  .aside-links {
    margin: 0;
    line-height: 2;
  }
  .comparison {
    margin-top: 48px;
  }
  .links {
    margin: 8px 0 16px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  .diff-table {
    table-layout: fixed;
  }
  .diff-table th {
    width: 50%;
  }
  .diff-table td {
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    line-height: 1.85;
    overflow-wrap: anywhere;
  }
  .diff-table td.old {
    padding-right: 20px;
  }
  .cite {
    margin-right: 6px;
    font-family: var(--font-mono);
    font-size: 0.85em;
    color: var(--accent);
  }
  .title {
    margin-right: 6px;
    font-weight: 600;
  }
  .text {
    display: block;
  }
  .diff-empty {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--meta);
  }
  ins {
    background: var(--accent-wash);
    text-decoration: underline;
    text-decoration-color: var(--accent);
    text-underline-offset: 0.18em;
  }
  del {
    color: var(--ink-3);
    text-decoration-color: var(--ink-3);
  }
  tr.added td.new,
  tr.removed td.old {
    background: color-mix(in srgb, var(--accent) 4%, transparent);
  }
  :global(.diff-table .note) {
    margin-left: 6px;
  }
  .renumbered {
    margin: 12px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .renumbered .note {
    margin-right: 8px;
    padding: 1px 6px;
    border: 1px solid var(--rule);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .addendum {
    margin-top: 32px;
  }
  .back {
    margin: 40px 0 0;
  }
  /* 좁은 화면: 두 칸을 위아래로 쌓고 칸마다 "개정 전/후"를 붙인다 */
  @container (max-width: 559px) {
    .diff-table thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
    .diff-table,
    .diff-table tbody,
    .diff-table tr,
    .diff-table td {
      display: block;
      width: 100%;
    }
    .diff-table caption {
      display: block;
    }
    .diff-table tbody tr {
      padding: 12px 0;
      border-bottom: 1px solid var(--rule-row);
    }
    .diff-table tbody tr:last-child {
      border-bottom: 0;
    }
    .diff-table tbody td {
      padding: 0 !important;
      border: 0 !important;
    }
    .diff-table td + td {
      margin-top: 8px;
    }
    .diff-table td::before {
      content: attr(data-side);
      display: block;
      font-family: var(--font-mono);
      font-size: var(--text-xs);
      color: var(--meta);
    }
  }
</style>
