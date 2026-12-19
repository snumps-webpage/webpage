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
  h3 {
    font-size: 1rem;
    margin: 1rem 0 0.4rem;
    text-align: center;
  }
  p {
    margin: 0.25rem 0;
    line-height: 1.65;
  }
  .sub {
    padding-left: 1.1rem;
  }
  .sub[data-kind="paragraph"] {
    padding-left: 0.4rem;
  }
  .ref {
    text-decoration: underline;
    text-decoration-color: var(--latex-accent);
  }
  .ref.bad {
    color: var(--color-danger-text, #b00);
    font-weight: 700;
  }
</style>
