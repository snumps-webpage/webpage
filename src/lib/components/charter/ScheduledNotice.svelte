<script lang="ts">
  import { dateText } from "$lib/charter-view";
  import Notice from "$lib/components/paper/Notice.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";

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
  <Notice as="aside" class="charter-scheduled" aria-label="시행 예정 개정">
    <Tag tone="accent">시행 예정</Tag>
    {#if n.amendment}
      {#if n.amendment.href}<a href={n.amendment.href}>{n.amendment.text}</a
        >{:else}{n.amendment.text}{/if}이
    {:else}
      새 판이
    {/if}
    {dateText(n.effectiveAt)}부터 시행됩니다.
    <a href={n.editionHref}>시행될 전문 보기</a>
  </Notice>
{/each}

<style>
  :global(.charter-scheduled) {
    margin: 0 0 16px;
  }
</style>
