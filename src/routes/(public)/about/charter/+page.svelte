<script lang="ts">
  import { page } from "$app/state";
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import PublicDirectoryNav from "$lib/components/public/PublicDirectoryNav.svelte";
  import CharterDocument from "$lib/components/charter/CharterDocument.svelte";
  import ScheduledNotice from "$lib/components/charter/ScheduledNotice.svelte";
  import { MANUSCRIPT } from "$lib/constants";
  import { ABOUT_NAV } from "$lib/public-navigation";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const charter = $derived(data.charter);
</script>

<svelte:head
  ><title>회칙 · 서울대학교 수학문제연구회</title><meta
    name="description"
    content="서울대학교 수학문제연구회(SNUMPS) 현행 회칙 전문과 개정 이력입니다."
  /></svelte:head
>

<article class="paper-document static-paper">
  <ManuscriptHeader
    title={charter.title}
    subtitle="Current Charter and Revision History"
    figure={MANUSCRIPT.FIGURES.CHARTER}
  />
  <PublicDirectoryNav items={[...ABOUT_NAV]} />

  <p class="charter-note">
    현행본 전문입니다. 조문 옆 표시는 그 조를 마지막으로 바꾼 개정이며, 지난
    판과 개정마다의 신구조문대비표는
    <a href="/about/charter/history">개정 이력</a>에 보존합니다.
  </p>

  <ScheduledNotice notices={charter.scheduled} />

  {#if charter.document}
    <CharterDocument document={charter.document} />
  {:else}
    <p class="charter-note">시행 중인 판이 없습니다.</p>
  {/if}

  {#if charter.bylaws.length > 0}
    <section class="bylaws" id="세칙">
      <h2>세칙</h2>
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
    <section class="bylaws">
      <h2>세칙</h2>
      <p class="bylaw-empty">
        공포된 세칙이 없습니다. 세칙은 개정안으로 신설해 공포하면 여기에
        보입니다.
      </p>
      <p class="admin-mark">이 절은 관리자에게만 표시됩니다.</p>
    </section>
  {/if}
</article>

<style>
  .charter-note {
    margin: 0 0 1rem;
    color: var(--latex-muted);
    font-size: 0.8rem;
    line-height: 1.7;
  }
  .charter-note a {
    color: var(--latex-accent);
  }
  .bylaws {
    margin-top: 2rem;
    padding-top: 0.8rem;
    border-top: 1px solid var(--latex-rule);
  }
  .bylaws h2 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
    font-weight: 570;
  }
  .bylaws ul {
    margin: 0;
    padding-left: 1.2rem;
  }
  .bylaws li {
    font-size: 0.85rem;
    line-height: 1.8;
  }
  .basis {
    margin-left: 0.5rem;
    color: var(--latex-muted);
    font-size: 0.75rem;
  }
  .bylaw-empty {
    margin: 0.3rem 0 0;
    color: var(--latex-muted);
    font-size: 0.83rem;
  }
  .admin-mark {
    margin: 0.3rem 0 0;
    color: var(--latex-accent);
    font-family: var(--font-mono);
    font-size: 0.62rem;
  }
</style>
