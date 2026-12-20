<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import CharterDocument from "$lib/components/charter/CharterDocument.svelte";
  import ScheduledNotice from "$lib/components/charter/ScheduledNotice.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const bylaw = $derived(data.bylaw);
</script>

<svelte:head
  ><title>{bylaw.title} · 서울대학교 수학문제연구회</title></svelte:head
>

<PublicPage title={bylaw.title} meta="세칙 · 현행" section="about">
  {#snippet lead()}
    <p>
      {#if bylaw.basis}
        근거:
        {#if bylaw.basis.href}<a href={bylaw.basis.href}>{bylaw.basis.text}</a
          >{:else}{bylaw.basis.text}{/if} ·
      {/if}
      <a href="/about/charter">현행 회칙</a> ·
      <a href="/about/charter/history">개정 이력</a>
    </p>
  {/snippet}

  <ScheduledNotice notices={bylaw.scheduled} />

  {#if bylaw.document}
    <CharterDocument document={bylaw.document} />
  {:else}
    <Notice>시행 중인 판이 없습니다.</Notice>
  {/if}
</PublicPage>
