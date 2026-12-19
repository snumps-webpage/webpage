<script lang="ts">
  import { dateText } from "$lib/charter-view";

  /** "시행 예정" 안내 — 공포됐지만 시행일이 오지 않은 판. */
  let {
    notices,
  }: {
    notices: {
      editionId: string;
      editionHref: string;
      effectiveAt: string | null;
      amendment: { text: string; href: string | null } | null;
    }[];
  } = $props();
</script>

{#each notices as n (n.editionId)}
  <aside class="scheduled" aria-label="시행 예정 개정">
    <span class="tag">시행 예정</span>
    {#if n.amendment}
      {#if n.amendment.href}<a href={n.amendment.href}>{n.amendment.text}</a
        >{:else}{n.amendment.text}{/if}이
    {:else}
      새 판이
    {/if}
    {dateText(n.effectiveAt)}부터 시행됩니다.
    <a href={n.editionHref}>시행될 전문 보기</a>
  </aside>
{/each}

<style>
  .scheduled {
    margin: 0 0 1rem;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--latex-rule);
    border-left: 3px solid var(--latex-accent);
    font-size: 0.8rem;
    line-height: 1.7;
  }
  .tag {
    margin-right: 0.4rem;
    color: var(--latex-accent);
    font-family: var(--font-mono);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.05em;
  }
  a {
    color: var(--latex-accent);
  }
</style>
