<script lang="ts">
  import { page } from "$app/state";
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import CharterDocument from "$lib/components/charter/CharterDocument.svelte";
  import ScheduledNotice from "$lib/components/charter/ScheduledNotice.svelte";
  import Button from "$lib/components/paper/Button.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const charter = $derived(data.charter);
  const latest = $derived(
    charter.document?.addenda.findLast((a) => a.amendment)?.amendment ?? null,
  );
</script>

<svelte:head
  ><title>회칙 · 서울대학교 수학문제연구회</title><meta
    name="description"
    content="서울대학교 수학문제연구회(SNUMPS) 현행 회칙 전문과 개정 이력입니다."
  /></svelte:head
>

<PublicPage
  title={charter.title}
  meta={latest ? `현행 · 최근 개정 〈${latest.text}〉` : "현행"}
  section="about"
>
  {#snippet lead()}
    <p class="charter-note">
      현행본 전문입니다. 조문 옆 방주는 그 조를 마지막으로 바꾼 개정이며, 지난
      판과 개정마다의 신구조문대비표는
      <a href="/about/charter/history">개정 이력</a>에 보존합니다.
    </p>
  {/snippet}
  {#snippet actions()}
    <Button href="/about/charter/history">개정 이력</Button>
  {/snippet}

  <ScheduledNotice notices={charter.scheduled} />

  {#if charter.document}
    <CharterDocument document={charter.document} />
  {:else}
    <Notice>시행 중인 판이 없습니다.</Notice>
  {/if}

  {#if charter.bylaws.length > 0}
    <section class="bylaws" id="세칙" aria-labelledby="bylaws-title">
      <SectionHeading id="bylaws-title" size="md">세칙</SectionHeading>
      <ul>
        {#each charter.bylaws as b (b.id)}
          <li>
            <a href={b.href}>{b.title}</a>
            {#if b.basis}
              <span class="basis"
                >근거 {#if b.basis.href}<a href={b.basis.href}>{b.basis.text}</a
                  >{:else}{b.basis.text}{/if}</span
              >
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {:else if page.data.isAdmin}
    <section class="bylaws" aria-labelledby="bylaws-title">
      <SectionHeading id="bylaws-title" size="md">세칙</SectionHeading>
      <p class="bylaw-empty">
        공포된 세칙이 없습니다. 세칙은 개정안으로 신설해 공포하면 여기에
        보입니다.
      </p>
      <p class="admin-mark">이 절은 관리자에게만 표시됩니다.</p>
    </section>
  {/if}
</PublicPage>

<style>
  .charter-note {
    margin: 0;
  }
  .bylaws {
    margin-top: 40px;
  }
  .bylaws ul {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--rule);
  }
  .bylaws li {
    padding: 10px 0;
    border-bottom: 1px solid var(--rule);
    line-height: 1.7;
  }
  .basis {
    margin-left: 8px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  .bylaw-empty {
    margin: 8px 0 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--ink-3);
  }
  .admin-mark {
    margin: 4px 0 0;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--accent);
  }
</style>
