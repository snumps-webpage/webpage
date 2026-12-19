<script lang="ts">
  import type { ViewDocument } from "$lib/charter-view";
  import CharterText from "./CharterText.svelte";

  /** 문서 한 판의 전문: 장 목차, 본문, 개정안별 부칙. */
  let { document, marks = true }: { document: ViewDocument; marks?: boolean } =
    $props();

  const chapters = $derived(document.body.filter((n) => n.kind === "chapter"));
</script>

{#if chapters.length > 0 || document.addenda.length > 0}
  <nav class="charter-toc" aria-label="장 목차">
    {#each chapters as chapter (chapter.id)}
      <a href="#{chapter.anchor ?? `n-${chapter.id}`}"
        >{chapter.label} {chapter.title}</a
      >
    {/each}
    {#if document.addenda.length > 0}<a href="#부칙">부칙</a>{/if}
  </nav>
{/if}

<CharterText nodes={document.body} {marks} />

{#if document.addenda.length > 0}
  <section class="addenda" id="부칙">
    {#each document.addenda as block, i (i)}
      <section class="addendum-block">
        <h2>
          부칙 {#if block.amendment}<span class="addendum-of"
              >〈{#if block.amendment.href}<a href={block.amendment.href}
                  >{block.amendment.text}</a
                >{:else}{block.amendment.text}{/if}〉</span
            >{/if}
        </h2>
        <CharterText nodes={block.nodes} marks={false} />
      </section>
    {/each}
  </section>
{/if}

<style>
  .charter-toc {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1rem;
    margin: 0 0 1.6rem;
    padding: 0.6rem 0;
    border-top: 1px solid var(--latex-rule);
    border-bottom: 1px solid var(--latex-rule);
  }
  .charter-toc a {
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.68rem;
    text-decoration: none;
  }
  .charter-toc a:hover {
    color: var(--latex-text);
    text-decoration: underline;
  }
  .addenda {
    scroll-margin-top: 4.5rem;
  }
  .addendum-block {
    margin: 1.8rem 0 0;
  }
  .addendum-block h2 {
    margin: 0 0 0.9rem;
    padding-bottom: 0.35rem;
    border-bottom: 2px solid var(--latex-rule);
    font-size: 1.05rem;
    font-weight: 570;
  }
  .addendum-of {
    margin-left: 0.1rem;
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 500;
  }
  .addendum-of a {
    color: inherit;
  }
  .addendum-of a:hover {
    color: var(--latex-text);
  }
</style>
