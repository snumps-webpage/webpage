<script lang="ts">
  import type { ViewNode, ViewPart } from "$lib/charter-view";

  /**
   * 회칙·세칙 본문(장·조·항·호·목) 렌더러. 번호·참조 글자·링크는 서버가 계산해
   * 준다($lib/server/public/charter.ts). 모든 노드에 영구 앵커 `n-<id>`, 장·조에는
   * "제3장"·"제5조" 앵커를 단다.
   */
  let {
    nodes,
    marks = true,
  }: {
    nodes: ViewNode[];
    /** 조 옆 개정 표시·관련 세칙 링크 */
    marks?: boolean;
  } = $props();
</script>

{#snippet parts(ps: ViewPart[])}{#each ps as p, i (i)}{#if p.href}<a
        class="ref"
        href={p.href}>{p.text}</a
      >{:else if p.missing}<span class="ref missing">{p.text}</span
      >{:else}{p.text}{/if}{/each}{/snippet}

{#snippet list(items: ViewNode[])}
  {#if items.length > 0}
    {#if items[0].unnumbered}
      <ul class="items dashed">
        {#each items as it (it.id)}
          <li id="n-{it.id}">
            {@render parts(it.parts)}{@render list(it.children)}
          </li>
        {/each}
      </ul>
    {:else}
      <ol class="items">
        {#each items as it (it.id)}
          <li id="n-{it.id}">
            <span class="it-no">{it.label}</span>{@render parts(
              it.parts,
            )}{@render list(it.children)}
          </li>
        {/each}
      </ol>
    {/if}
  {/if}
{/snippet}

{#snippet article(a: ViewNode)}
  <section class="article" id="n-{a.id}">
    <h3 id={a.anchor}><span class="art-no">{a.label}</span>({a.title})</h3>
    {#if a.parts.length > 0}
      <p class="clause plain">{@render parts(a.parts)}</p>
    {/if}
    {#each a.children as c (c.id)}
      {#if c.kind === "paragraph"}
        <p class="clause" id="n-{c.id}">
          <span class="cl-no">{c.label}</span>{@render parts(c.parts)}
        </p>
        {@render list(c.children)}
      {/if}
    {/each}
    {@render list(a.children.filter((c) => c.kind !== "paragraph"))}
    {#if marks && (a.amended || a.bylaws.length > 0)}
      <!-- 방주: 이 조를 마지막으로 바꾼 개정과 관련 세칙 -->
      <div class="article-note">
        {#if a.amended}
          {@const added = a.amended.text.startsWith("신설")}
          {@const text = added
            ? a.amended.text.replace(/^신설\s*·\s*/, "")
            : a.amended.text}
          <p>
            <span class="note-mark">{added ? "신설" : "개정"}</span>
            {#if a.amended.href}<a class="amend-mark" href={a.amended.href}
                >〈{text}〉</a
              >{:else}<span class="amend-mark">〈{text}〉</span>{/if}
          </p>
        {/if}
        {#if a.bylaws.length > 0}
          <p class="related">
            관련 세칙:
            {#each a.bylaws as b, i (i)}{#if i > 0},
              {/if}{#if b.href}<a href={b.href}>{b.text}</a
                >{:else}{b.text}{/if}{/each}
          </p>
        {/if}
      </div>
    {/if}
  </section>
{/snippet}

{#each nodes as n (n.id)}
  {#if n.kind === "chapter"}
    <section class="chapter" id="n-{n.id}">
      <h2 id={n.anchor}>
        <span class="ch-no">{n.label}</span>{n.title}
      </h2>
      {#each n.children as a (a.id)}{@render article(a)}{/each}
    </section>
  {:else}
    {@render article(n)}
  {/if}
{/each}

<style>
  .chapter {
    padding-top: 36px;
    scroll-margin-top: 16px;
  }
  .chapter h2 {
    margin: 0 0 6px;
    font-family: var(--font-serif);
    font-size: clamp(1.1875rem, 1.05rem + 0.5vw, 1.375rem);
    font-weight: 700;
    line-height: 1.4;
  }
  .ch-no {
    margin-right: 12px;
    font-family: var(--font-mono);
    font-size: 0.64em;
    font-weight: 400;
    color: var(--section-no);
  }
  .article {
    display: grid;
    grid-template-columns: var(--golden);
    column-gap: var(--gutter);
    align-items: start;
    padding: 22px 0;
    border-top: 1px solid var(--rule);
  }
  .article > * {
    grid-column: 1;
    min-width: 0;
  }
  .article h3,
  .chapter h2,
  .clause,
  .items li {
    scroll-margin-top: 16px;
  }
  .article h3 {
    margin: 0 0 10px;
    font-family: var(--font-serif);
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1.5;
  }
  .art-no {
    margin-right: 8px;
    color: var(--accent);
  }
  .clause {
    margin: 0;
    font-size: var(--text-body);
    line-height: 1.95;
    text-indent: -1.35em;
    padding-left: 1.35em;
    overflow-wrap: anywhere;
  }
  .clause.plain {
    text-indent: 0;
    padding-left: 0;
  }
  .clause + .clause,
  .items + .clause {
    margin-top: 8px;
  }
  .cl-no {
    display: inline-block;
    min-width: 1.35em;
    text-indent: 0;
    font-family: var(--font-mono);
    font-size: 0.92em;
    color: var(--section-no);
  }
  .items {
    margin: 4px 0 6px;
    padding-left: 2.6em;
    list-style: none;
  }
  .items li {
    font-size: 0.96875rem;
    line-height: 1.9;
    text-indent: -1.6em;
    padding-left: 1.6em;
    overflow-wrap: anywhere;
  }
  .items .items {
    margin: 2px 0 4px;
    padding-left: 1.2em;
    text-indent: 0;
  }
  .it-no {
    display: inline-block;
    min-width: 1.6em;
    text-indent: 0;
    font-family: var(--font-mono);
    font-size: 0.88em;
    color: var(--ink-3);
  }
  .items.dashed {
    padding-left: 1.8em;
  }
  .items.dashed li::before {
    content: "—";
    margin-right: 0.45rem;
    color: var(--meta);
  }
  .ref {
    color: inherit;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--accent) 55%, transparent);
    text-underline-offset: 0.18em;
  }
  .ref:hover {
    color: var(--accent);
  }
  .ref.missing {
    text-decoration: line-through;
    color: var(--meta);
  }
  /* 방주 (margin column) */
  .article > .article-note {
    grid-column: 2;
    grid-row: 1 / span 12;
    padding-left: 24px;
    border-left: 1px solid var(--rule);
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .article-note p {
    margin: 0;
  }
  .article-note p + p {
    margin-top: 6px;
  }
  .note-mark {
    margin-right: 4px;
    font-family: var(--font-mono);
    color: var(--accent);
  }
  .amend-mark {
    white-space: nowrap;
  }
  a.amend-mark {
    text-decoration: none;
  }
  a.amend-mark:hover {
    text-decoration: underline;
  }
  @container (max-width: 719px) {
    .article {
      grid-template-columns: minmax(0, 1fr);
      padding: 16px 0;
    }
    .article > .article-note {
      grid-column: 1;
      grid-row: auto;
      margin-top: 10px;
      padding-left: 10px;
      border-left-width: 2px;
      font-size: var(--text-xs);
      line-height: 1.6;
    }
    .chapter {
      padding-top: 24px;
    }
    .article h3 {
      margin-bottom: 8px;
      font-size: 1rem;
    }
    .clause {
      font-size: 0.9375rem;
      line-height: 1.9;
    }
  }
</style>
