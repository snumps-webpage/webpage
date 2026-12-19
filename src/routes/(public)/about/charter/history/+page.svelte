<script lang="ts">
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import PublicDirectoryNav from "$lib/components/public/PublicDirectoryNav.svelte";
  import { dateText } from "$lib/charter-view";
  import { ABOUT_NAV } from "$lib/public-navigation";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const STATE_LABEL = { current: "현행", scheduled: "시행 예정", past: "" };
</script>

<svelte:head
  ><title>회칙 개정 이력 · 서울대학교 수학문제연구회</title><meta
    name="description"
    content="서울대학교 수학문제연구회(SNUMPS) 회칙·세칙의 개정 목록입니다."
  /></svelte:head
>

<article class="paper-document static-paper">
  <ManuscriptHeader
    title="회칙 개정 이력"
    subtitle="Charter Revision History"
    figure="Table P-4a · Charter Amendments"
  />
  <PublicDirectoryNav items={[...ABOUT_NAV]} />

  <p class="history-note">
    최근 개정부터 보입니다. 개정명을 누르면 공포문과 신구조문대비표를, 최초 판을
    누르면 그 판의 전문을 봅니다. <a href="/about/charter">현행 회칙</a>
  </p>

  {#if data.entries.length === 0}
    <p class="history-note">공포된 판이 없습니다.</p>
  {:else}
    <div class="paper-table-container">
      <table class="paper-table history-table">
        <thead>
          <tr>
            <th scope="col">개정명</th>
            <th scope="col">종류</th>
            <th scope="col">공포일</th>
            <th scope="col">시행일</th>
          </tr>
        </thead>
        <tbody>
          {#each data.entries as e (e.id)}
            <tr>
              <td>
                <a href={e.href}>{e.title}</a>
                {#if STATE_LABEL[e.state]}<span class="state {e.state}"
                    >{STATE_LABEL[e.state]}</span
                  >{/if}
                {#if e.documents.length > 1 || (e.documents.length === 1 && e.documents[0] !== "회칙")}
                  <span class="docs">{e.documents.join(" · ")}</span>
                {/if}
              </td>
              <td>{e.kindLabel}</td>
              <td class="date" class:missing={!e.promulgatedAt}
                >{dateText(e.promulgatedAt)}</td
              >
              <td class="date" class:missing={!e.effectiveAt}
                >{dateText(e.effectiveAt)}</td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</article>

<style>
  .history-note {
    margin: 0 0 1rem;
    color: var(--latex-muted);
    font-size: 0.8rem;
    line-height: 1.7;
  }
  .history-note a,
  .history-table a {
    color: var(--latex-accent);
  }
  .history-table td {
    font-size: 0.83rem;
  }
  .date {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    white-space: nowrap;
  }
  .date.missing {
    color: var(--latex-muted);
  }
  .state {
    margin-left: 0.4rem;
    padding: 0.05rem 0.35rem;
    border: 1px solid currentColor;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    white-space: nowrap;
  }
  .state.current {
    color: var(--latex-accent);
  }
  .state.scheduled {
    color: var(--latex-muted);
  }
  .docs {
    display: block;
    color: var(--latex-muted);
    font-size: 0.7rem;
  }
</style>
