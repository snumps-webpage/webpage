<script lang="ts">
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import PublicDirectoryNav from "$lib/components/public/PublicDirectoryNav.svelte";
  import CharterText from "$lib/components/charter/CharterText.svelte";
  import { dateText } from "$lib/charter-view";
  import { ABOUT_NAV } from "$lib/public-navigation";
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

<article class="paper-document archive-paper">
  <ManuscriptHeader
    title={a.title}
    subtitle="Promulgation of Charter Amendment"
    figure="Document P-4d · Amendment"
  />
  <PublicDirectoryNav items={[...ABOUT_NAV]} />

  <section class="promulgation" aria-label="공포문">
    <h2>공포문</h2>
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
    <h3>개정 이유</h3>
    {#if a.reason}
      <p class="reason">{a.reason}</p>
    {:else}
      <p class="reason missing">기록 없음</p>
    {/if}
  </section>

  {#each data.changes as c (c.editionHref)}
    <section class="comparison">
      <h2>
        신구조문대비표{#if data.changes.length > 1 || c.documentTitle !== "회칙"}
          — {c.documentTitle}{/if}
      </h2>
      <p class="links">
        {#if c.baseEditionHref}<a href={c.baseEditionHref}>개정 전 전문</a> ·
        {/if}<a href={c.editionHref}>개정 후 전문</a> ·
        <a href={c.documentHref}>현행 {c.documentTitle}</a>
      </p>

      {#if c.rows.length === 0}
        <p class="links">바뀐 조문이 없습니다.</p>
      {:else}
        <div class="paper-table-container">
          <table class="paper-table diff-table">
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
                    {#if r.moved}<span class="note">이동</span>{/if}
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
          <h2>부칙</h2>
          <CharterText nodes={c.addendum} marks={false} />
        </section>
      {/if}
    </section>
  {/each}

  <p class="links back">
    <a href="/about/charter/history">← 개정 이력</a>
  </p>
</article>

<style>
  .promulgation h2,
  .comparison h2 {
    margin: 0 0 0.6rem;
    padding-bottom: 0.35rem;
    border-bottom: 2px solid var(--latex-rule);
    font-size: 1.05rem;
    font-weight: 570;
  }
  .promulgation h3 {
    margin: 0.9rem 0 0.3rem;
    font-size: 0.85rem;
    font-weight: 570;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.25rem 1rem;
    margin: 0;
    font-size: 0.83rem;
  }
  dt {
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.72rem;
    line-height: 1.6rem;
  }
  dd {
    margin: 0;
    line-height: 1.6rem;
  }
  .date {
    font-family: var(--font-mono);
    font-size: 0.78rem;
  }
  .missing {
    color: var(--latex-muted);
  }
  .reason {
    margin: 0;
    font-size: 0.83rem;
    line-height: 1.8;
    white-space: pre-line;
  }
  .comparison {
    margin-top: 2rem;
  }
  .links {
    margin: 0 0 0.5rem;
    color: var(--latex-muted);
    font-size: 0.75rem;
  }
  .links a {
    color: var(--latex-accent);
  }
  .diff-table {
    table-layout: fixed;
  }
  .diff-table th {
    width: 50%;
  }
  .diff-table td {
    vertical-align: top;
    font-size: 0.82rem;
    line-height: 1.75;
    overflow-wrap: anywhere;
  }
  .cite {
    margin-right: 0.35rem;
    color: var(--latex-accent);
    font-family: var(--font-mono);
    font-size: 0.72rem;
  }
  .title {
    margin-right: 0.35rem;
    font-weight: 570;
  }
  .text {
    display: block;
  }
  .diff-empty {
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  ins {
    background: color-mix(in srgb, var(--latex-accent) 16%, transparent);
    text-decoration: underline;
    text-decoration-color: var(--latex-accent);
  }
  del {
    background: color-mix(in srgb, var(--latex-muted) 14%, transparent);
    color: var(--latex-muted);
  }
  tr.added td.new,
  tr.removed td.old {
    background: color-mix(in srgb, var(--latex-accent) 5%, transparent);
  }
  .note {
    margin-left: 0.3rem;
    padding: 0.02rem 0.3rem;
    border: 1px solid var(--latex-rule);
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    white-space: nowrap;
  }
  .renumbered {
    margin: 0.4rem 0 0;
    color: var(--latex-muted);
    font-size: 0.75rem;
    line-height: 1.7;
  }
  .renumbered .note {
    margin: 0 0.4rem 0 0;
  }
  .addendum {
    margin-top: 1.4rem;
  }
  .back {
    margin-top: 2rem;
  }
  /* 좁은 화면: 두 칸을 위아래로 쌓고 칸마다 "개정 전/후"를 붙인다 */
  @media (max-width: 640px) {
    .diff-table thead {
      display: none;
    }
    .diff-table,
    .diff-table tbody,
    .diff-table tr,
    .diff-table td {
      display: block;
      width: 100%;
    }
    .diff-table tr {
      border-bottom: 1px solid var(--latex-rule);
    }
    .diff-table td {
      border-bottom: 0;
    }
    .diff-table td::before {
      content: attr(data-side);
      display: block;
      color: var(--latex-muted);
      font-family: var(--font-mono);
      font-size: 0.6rem;
      letter-spacing: 0.05em;
    }
  }
</style>
