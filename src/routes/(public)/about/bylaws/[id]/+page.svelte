<script lang="ts">
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import PublicDirectoryNav from "$lib/components/public/PublicDirectoryNav.svelte";
  import CharterDocument from "$lib/components/charter/CharterDocument.svelte";
  import ScheduledNotice from "$lib/components/charter/ScheduledNotice.svelte";
  import { ABOUT_NAV } from "$lib/public-navigation";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const bylaw = $derived(data.bylaw);
</script>

<svelte:head
  ><title>{bylaw.title} · 서울대학교 수학문제연구회</title></svelte:head
>

<article class="paper-document static-paper">
  <ManuscriptHeader
    title={bylaw.title}
    subtitle="Bylaw"
    figure="Document P-4b · Bylaw"
  />
  <PublicDirectoryNav items={[...ABOUT_NAV]} />

  <p class="bylaw-note">
    {#if bylaw.basis}
      근거:
      {#if bylaw.basis.href}<a href={bylaw.basis.href}>{bylaw.basis.text}</a
        >{:else}{bylaw.basis.text}{/if} ·
    {/if}
    <a href="/about/charter">현행 회칙</a> ·
    <a href="/about/charter/history">개정 이력</a>
  </p>

  <ScheduledNotice notices={bylaw.scheduled} />

  {#if bylaw.document}
    <CharterDocument document={bylaw.document} />
  {:else}
    <p class="bylaw-note">시행 중인 판이 없습니다.</p>
  {/if}
</article>

<style>
  .bylaw-note {
    margin: 0 0 1rem;
    color: var(--latex-muted);
    font-size: 0.8rem;
    line-height: 1.7;
  }
  .bylaw-note a {
    color: var(--latex-accent);
  }
</style>
