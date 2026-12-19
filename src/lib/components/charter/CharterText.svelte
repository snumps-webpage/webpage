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
    <h3 id={a.anchor}>
      <span class="art-no">{a.label}</span>({a.title}) {#if marks && a.amended}{#if a.amended.href}<a
            class="amend-mark"
            href={a.amended.href}>〈{a.amended.text}〉</a
          >{:else}<span class="amend-mark">〈{a.amended.text}〉</span>{/if}
      {/if}
    </h3>
    {#if a.parts.length > 0}
      <p class="clause">{@render parts(a.parts)}</p>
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
    {#if marks && a.bylaws.length > 0}
      <p class="related">
        관련 세칙:
        {#each a.bylaws as b, i (i)}{#if i > 0},
          {/if}{#if b.href}<a href={b.href}>{b.text}</a
            >{:else}{b.text}{/if}{/each}
      </p>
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
    margin: 1.8rem 0 0;
  }
  .chapter h2 {
    margin: 0 0 0.9rem;
    padding-bottom: 0.35rem;
    border-bottom: 2px solid var(--latex-rule);
    font-size: 1.05rem;
    font-weight: 570;
  }
  .ch-no {
    margin-right: 0.5rem;
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.72rem;
  }
  .article {
    margin: 0 0 1.1rem;
    scroll-margin-top: 4.5rem;
  }
  .article h3,
  .chapter h2,
  .clause,
  .items li {
    scroll-margin-top: 4.5rem;
  }
  .article h3 {
    margin: 0 0 0.35rem;
    font-size: 0.9rem;
    font-weight: 570;
  }
  .art-no {
    margin-right: 0.4rem;
    color: var(--latex-accent);
    font-family: var(--font-mono);
    font-size: 0.72rem;
  }
  .amend-mark {
    margin-left: 0.1rem;
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
  }
  a.amend-mark:hover {
    color: var(--latex-text);
    text-decoration: underline;
  }
  .clause {
    margin: 0 0 0.3rem;
    font-size: 0.85rem;
    line-height: 1.85;
    text-indent: -1.05rem;
    padding-left: 1.05rem;
    overflow-wrap: anywhere;
  }
  .cl-no {
    margin-right: 0.3rem;
    font-family: var(--font-mono);
    font-size: 0.78em;
  }
  .items {
    margin: 0.15rem 0 0.5rem;
    padding-left: 2.1rem;
    list-style: none;
  }
  .items li {
    font-size: 0.83rem;
    line-height: 1.8;
    text-indent: -1.3rem;
    padding-left: 1.3rem;
    overflow-wrap: anywhere;
  }
  .items .items {
    margin: 0.1rem 0 0.2rem;
    padding-left: 1rem;
    text-indent: 0;
  }
  .it-no {
    display: inline-block;
    min-width: 1.3rem;
    text-indent: 0;
    font-family: var(--font-mono);
    font-size: 0.85em;
  }
  .items.dashed {
    padding-left: 1.5rem;
  }
  .items.dashed li::before {
    content: "—";
    margin-right: 0.45rem;
    color: var(--latex-muted);
  }
  .ref {
    color: inherit;
    text-decoration: underline;
    text-decoration-color: color-mix(
      in srgb,
      var(--latex-accent) 55%,
      transparent
    );
    text-underline-offset: 0.18em;
  }
  .ref:hover {
    color: var(--latex-accent);
  }
  .ref.missing {
    text-decoration: line-through;
    color: var(--latex-muted);
  }
  .related {
    margin: 0.2rem 0 0;
    color: var(--latex-muted);
    font-size: 0.75rem;
  }
  .related a {
    color: var(--latex-accent);
  }
</style>
