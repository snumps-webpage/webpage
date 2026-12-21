<script lang="ts">
  import PreviewNode from "./PreviewNode.svelte";
  import type { CharterNode, ResolvedPart, Segment } from "$lib/domain/charter";

  let {
    node,
    labelOf,
    resolve,
  }: {
    node: CharterNode;
    labelOf: (id: string) => string;
    resolve: (text: readonly Segment[]) => ResolvedPart[];
  } = $props();

  const parts = $derived(resolve(node.text));
</script>

{#snippet text()}
  {#each parts as part, i (i)}
    {#if part.kind === "ref"}<span class="ref" class:bad={part.problem !== null}
        >{part.text}</span
      >{:else}{part.text}{/if}
  {/each}
{/snippet}

{#if node.kind === "chapter"}
  <section class="chapter">
    <h3>{labelOf(node.id)} {node.title}</h3>
    {#each node.children as c (c.id)}<PreviewNode
        node={c}
        {labelOf}
        {resolve}
      />{/each}
  </section>
{:else if node.kind === "article"}
  <div class="article">
    <p>
      <strong>{labelOf(node.id)}({node.title})</strong>
      {@render text()}
    </p>
    {#each node.children as c (c.id)}<PreviewNode
        node={c}
        {labelOf}
        {resolve}
      />{/each}
  </div>
{:else}
  <div class="sub" data-kind={node.kind}>
    <p><span class="num">{labelOf(node.id)}</span> {@render text()}</p>
    {#each node.children as c (c.id)}<PreviewNode
        node={c}
        {labelOf}
        {resolve}
      />{/each}
  </div>
{/if}

<style>
  /* public charter look: serif, 장 centred, 조 bold, 항·호 indented */
  h3 {
    margin: 28px 0 10px;
    font-family: var(--font-serif);
    font-size: 1.125rem;
    font-weight: 700;
    text-align: center;
  }
  .article {
    margin-top: 14px;
  }
  p {
    margin: 4px 0;
    font-family: var(--font-serif);
    line-height: var(--leading-read);
  }
  .article > p > strong {
    font-weight: 600;
  }
  .sub {
    padding-left: 18px;
  }
  .sub[data-kind="paragraph"] {
    padding-left: 6px;
  }
  .num {
    font-family: var(--font-serif);
    color: var(--ink-2);
  }
  .ref {
    text-decoration: underline;
    text-decoration-color: var(--accent);
    text-decoration-thickness: 1px;
    text-underline-offset: 0.18em;
  }
  .ref.bad {
    color: var(--danger-ink);
    font-weight: 700;
  }
</style>
