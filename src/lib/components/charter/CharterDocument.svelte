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
    gap: 2px 20px;
    margin: 0;
    padding: 10px 0;
    border-bottom: 1px solid var(--rule);
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .charter-toc a {
    display: inline-flex;
    align-items: center;
    min-height: 32px;
    text-decoration: none;
  }
  .charter-toc a:hover {
    text-decoration: underline;
  }
  .addenda {
    scroll-margin-top: 16px;
  }
  .addendum-block {
    padding-top: 36px;
  }
  .addendum-block:last-child {
    border-bottom: 2px solid var(--rule-strong);
  }
  .addendum-block h2 {
    margin: 0 0 6px;
    font-family: var(--font-serif);
    font-size: clamp(1.1875rem, 1.05rem + 0.5vw, 1.375rem);
    font-weight: 700;
  }
  .addendum-of {
    margin-left: 4px;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 400;
    color: var(--meta);
  }
  @media (max-width: 599px) {
    .charter-toc {
      gap: 0 14px;
      font-size: 0.8125rem;
    }
    .charter-toc a {
      min-height: var(--touch);
    }
  }
</style>
