<script lang="ts">
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import Button from "$lib/components/paper/Button.svelte";
  import { cohortLabel } from "$lib/domain/executive-profile";

  let { data } = $props();
  const history = $derived(
    data.terms.map((term) => ({ term: term.term, executives: term.holders })),
  );

  function termLabel(term: string) {
    const [year, semester] = term.split("-");
    const semesterLabel =
      { "1": "1학기", "2": "2학기", W: "겨울", S: "여름" }[semester] ??
      semester;
    return `20${year}년 ${semesterLabel}`;
  }
</script>

<svelte:head>
  <title>역대 회장단 · 서울대학교 수학문제연구회</title>
  <meta
    name="description"
    content="서울대학교 수학문제연구회의 학기별 회장과 부회장 기록입니다."
  />
</svelte:head>

<PublicPage title="역대 회장단" meta="공개 문서 · 임원 기록" section="about">
  {#snippet lead()}
    <p>
      학기별 직책 기록에서 회장·부회장만 가져옵니다. 학과·학번·이메일·근황은
      각자 공개하기로 고른 항목만 보이며, 전화번호는 현 회장단에만 표시됩니다.
    </p>
  {/snippet}
  {#snippet actions()}
    <Button href="/members">전체 회원 명단</Button>
  {/snippet}

  {#if data.dataAvailable}
    <div class="history-list">
      {#each history as term, termIndex (term.term)}
        <section class="term-section" aria-labelledby="term-{term.term}">
          <div class="term-head">
            <SectionHeading number={term.term} id="term-{term.term}"
              >{termLabel(term.term)}</SectionHeading
            >
            {#if termIndex === 0}<Tag tone="accent">현 회장단</Tag>{/if}
          </div>
          <div class="executive-grid">
            {#each term.executives as executive (`${executive.name}-${executive.title}`)}
              <article class="executive-card">
                <p class="role">{executive.title}</p>
                <h3>{executive.name}</h3>
                {#if executive.profile}
                  {@const info = executive.profile}
                  {@const line = [
                    info.department,
                    info.cohort && cohortLabel(info.cohort),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  <div class="info-block">
                    {#if line}<p class="info-line">{line}</p>{/if}
                    {#if info.publicEmail}
                      <a href={`mailto:${info.publicEmail}`}
                        >{info.publicEmail}</a
                      >
                    {/if}
                    {#if info.bio}<p class="info-bio">
                        {info.bio}
                      </p>{/if}
                  </div>
                {/if}
                {#if executive.contact}
                  <div class="contact-block">
                    {#if executive.contact.includes("@")}
                      <a href={`mailto:${executive.contact}`}
                        >{executive.contact}</a
                      >
                    {:else}
                      <a
                        href={`tel:${executive.contact.replace(/[^\d+]/g, "")}`}
                      >
                        {executive.contact}
                      </a>
                    {/if}
                  </div>
                {/if}
              </article>
            {/each}
          </div>
        </section>
      {:else}
        <p class="empty-state">등록된 회장단 기록이 없습니다.</p>
      {/each}
    </div>
  {:else}
    <Notice tone="error" role="alert"
      >임원 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</Notice
    >
  {/if}
</PublicPage>

<style>
  .history-list {
    border-bottom: 2px solid var(--rule-strong);
  }
  .term-section {
    padding: 28px 0;
    border-top: 1px solid var(--rule);
  }
  .term-section:first-child {
    padding-top: 0;
    border-top: 0;
  }
  .term-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
  }
  .executive-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 var(--gutter);
    margin-top: 14px;
  }
  .executive-card {
    min-width: 0;
    padding-top: 14px;
    border-top: 1px solid var(--rule-row);
  }
  .role {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--meta);
  }
  h3 {
    margin: 2px 0 0;
    font-size: 1.1875rem;
    font-weight: 600;
  }
  .info-block {
    display: grid;
    gap: 4px;
    margin-top: 6px;
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .info-block p {
    margin: 0;
  }
  .info-line {
    color: var(--ink-3);
  }
  .info-block a,
  .contact-block a {
    width: fit-content;
    max-width: 100%;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  .info-bio {
    line-height: 1.7;
    color: var(--ink-2);
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .contact-block {
    display: grid;
    gap: 2px;
    margin-top: 8px;
  }
  .empty-state {
    margin: 0;
    padding: 28px 0;
    font-family: var(--font-sans);
    color: var(--meta);
    text-align: center;
  }
  @container (max-width: 559px) {
    .executive-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .executive-card + .executive-card {
      margin-top: 14px;
    }
  }
</style>
