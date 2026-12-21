<script lang="ts">
  import { signIn } from "@auth/sveltekit/client";
  import Cover from "$lib/components/paper/Cover.svelte";
  import Button from "$lib/components/paper/Button.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import MarginNote from "$lib/components/paper/MarginNote.svelte";
  import FootnoteRef from "$lib/components/paper/FootnoteRef.svelte";
  import { REGULAR_RECORD_THRESHOLD } from "$lib/domain/member-activity";
  import {
    formatArchiveTerm,
    type PublicRecentSeminar,
  } from "$lib/domain/public-content";
  import { formatKstShortDate } from "$lib/domain/date-format";

  /**
   * Guest home (`/` signed out): cover, abstract, recent seminars, activities,
   * joining. `recentSeminars` comes from the load (server/public/archive-lists.ts
   * `recentPublicSeminars`) — the public archive's seminars, newest first; the
   * section is left out when there are none.
   */
  let { recentSeminars = [] }: { recentSeminars?: PublicRecentSeminar[] } =
    $props();

  const leadSeminar = $derived(recentSeminars[0]);
  const moreSeminars = $derived(recentSeminars.slice(1));
  /** §1 is the recent seminars when they are shown, so 활동 moves to §2. */
  const activitiesNo = $derived(recentSeminars.length > 0 ? 2 : 1);

  const KIND_LABEL = { regular: "정기", irregular: "비정기" } as const;

  function seminarMeta(s: PublicRecentSeminar, long: boolean): string {
    const kind = s.kind ? KIND_LABEL[s.kind] + (long ? " 세미나" : "") : null;
    const when = s.scheduledAt
      ? formatKstShortDate(s.scheduledAt)
      : formatArchiveTerm(s.term);
    return [kind, when, s.speakerLine || null].filter(Boolean).join(" · ");
  }

  const seminarHref = (s: PublicRecentSeminar) =>
    `/archive/seminars/${encodeURIComponent(s.id)}`;

  const activities = [
    {
      no: "1",
      title: "세미나",
      text: "매 학기 초에 주기와 횟수를 공지하고 신청을 받습니다.",
      href: "/archive/seminars",
      link: "세미나 기록",
    },
    {
      no: "2",
      title: "스터디",
      text: "교재를 정해 함께 읽고, 회차와 출석을 기록합니다.",
      href: "/archive/studies",
      link: "스터디 기록",
    },
    {
      no: "3",
      title: "아카이브",
      text: "지난 활동의 기록과 자료를 누구나 볼 수 있습니다.",
      href: "/archive",
      link: "활동 아카이브",
    },
  ];
</script>

<Cover>
  {#snippet kicker()}
    <span class="kicker-wide"
      >SEOUL NATIONAL UNIVERSITY · MATHEMATICAL PROBLEM SOLVERS</span
    ><span class="kicker-narrow">SNU · MATHEMATICAL PROBLEM SOLVERS</span>
  {/snippet}
  {#snippet title()}서울대학교<br />수학문제연구회{/snippet}
  {#snippet lead()}
    <p>
      수학을 좋아하는 서울대학교 학생들이 모여 자유롭게 생각을 나누고, 수학의
      다양한 주제를 함께 배우며 성장합니다.
    </p>
  {/snippet}
  {#snippet actions()}
    <Button href="#join" variant="primary" size="lg">가입 신청하기</Button>
    <Button href="/archive/seminars" size="lg">세미나 기록</Button>
  {/snippet}
</Cover>

<div class="landing">
  <Golden
    as="section"
    class="abstract"
    align="end"
    aria-labelledby="abstract-label"
  >
    <p class="label" id="abstract-label">ABSTRACT</p>
    <p class="abstract-text">
      학기마다 정기 세미나와 스터디를 열고, 기록은 아카이브에 남깁니다. 회원은
      학기마다 등록하며, 동아리 활동에 {REGULAR_RECORD_THRESHOLD}번 참여하면
      정회원이 됩니다.<FootnoteRef n={1} href="#fn-1" /> 활동 소식은 인스타그램과
      유튜브에도 올립니다.<FootnoteRef n={2} href="#fn-2" />
    </p>
    {#snippet aside()}
      <MarginNote mark="1" id="fn-1"
        >회칙 제5조. <a href="/about/charter#제5조">회칙 전문</a></MarginNote
      >
      <MarginNote mark="2" id="fn-2"
        ><a
          href="https://www.instagram.com/snu_mps"
          target="_blank"
          rel="noopener noreferrer">instagram.com/snu_mps</a
        >
        ·
        <a
          href="https://www.youtube.com/@snu_mps"
          target="_blank"
          rel="noopener noreferrer">youtube.com/@snu_mps</a
        ></MarginNote
      >
    {/snippet}
  </Golden>

  {#if leadSeminar}
    <section class="block" id="seminars" aria-labelledby="seminars-title">
      <div class="block-head">
        <SectionHeading number="§1" id="seminars-title"
          >최근 세미나</SectionHeading
        >
        <a class="p-more" href="/archive/seminars">세미나 아카이브 →</a>
      </div>
      {#snippet more()}
        {#each moreSeminars as s (s.id)}
          <article class="seminar">
            <p class="p-meta seminar-meta">{seminarMeta(s, false)}</p>
            <h3 class="seminar-title">
              <a href={seminarHref(s)}>{s.title}</a>
            </h3>
          </article>
        {/each}
      {/snippet}
      <Golden
        class="recent"
        rule={false}
        asideLandmark={false}
        aside={moreSeminars.length > 0 ? more : undefined}
      >
        <article class="seminar seminar--lead">
          <p class="p-meta seminar-meta">{seminarMeta(leadSeminar, true)}</p>
          <h3 class="seminar-title">
            <a href={seminarHref(leadSeminar)}>{leadSeminar.title}</a>
          </h3>
        </article>
      </Golden>
    </section>
  {/if}

  <section class="block" id="activities" aria-labelledby="activities-title">
    <SectionHeading number={`§${activitiesNo}`} id="activities-title"
      >활동</SectionHeading
    >
    <div class="activity-grid">
      {#each activities as a (a.no)}
        <div class="activity">
          <SectionHeading level={3} number={`${activitiesNo}.${a.no}`}
            >{a.title}</SectionHeading
          >
          <p>{a.text}</p>
          <a class="p-more" href={a.href}>{a.link} →</a>
        </div>
      {/each}
    </div>
  </section>

  <Golden
    as="section"
    id="join"
    class="join"
    align="center"
    rule={false}
    asideLandmark={false}
    aria-labelledby="join-title"
  >
    <SectionHeading id="join-title">이번 학기 회원 등록</SectionHeading>
    <p class="join-text">
      SNU 계정으로 로그인해 가입 신청서를 내면, 임원진 승인 후 이번 학기 회원이
      됩니다.
    </p>
    {#snippet aside()}
      <Button variant="primary" size="lg" onclick={() => signIn("google")}
        >SNU 계정으로 시작하기</Button
      >
      <p class="join-hint">@snu.ac.kr 계정만 이용할 수 있습니다.</p>
    {/snippet}
  </Golden>
</div>

<style>
  .kicker-narrow {
    display: none;
  }
  @container (max-width: 719px) {
    .kicker-wide {
      display: none;
    }
    .kicker-narrow {
      display: inline;
    }
  }
  .landing {
    box-sizing: border-box;
    max-width: var(--sheet-max);
    margin-inline: auto;
    padding: 0 var(--sheet-pad);
    container-type: inline-size;
  }
  .landing :global(.abstract) {
    padding: 48px 0;
    border-bottom: 1px solid var(--rule);
  }
  .label {
    margin: 0 0 8px;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    letter-spacing: 0.08em;
    color: var(--meta);
  }
  .abstract-text {
    margin: 0;
    font-size: 1.0625rem;
    line-height: var(--leading-read);
    color: #2b3036;
  }
  .block {
    padding: 56px 0;
    border-bottom: 1px solid var(--rule);
  }
  .block-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 12px;
    margin-bottom: 8px;
  }
  .seminar {
    padding: 20px 0;
    border-top: 1px solid var(--rule);
  }
  .seminar--lead {
    padding: 26px 0;
  }
  .seminar-meta {
    margin-bottom: 6px;
    font-size: var(--text-xs);
  }
  .seminar--lead .seminar-meta {
    margin-bottom: 10px;
  }
  .seminar-title {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 1.125rem;
    font-weight: 600;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .seminar--lead .seminar-title {
    font-size: 1.625rem;
    font-weight: 700;
    line-height: 1.4;
  }
  .seminar-title a {
    color: var(--ink);
    text-decoration: none;
  }
  .seminar-title a:hover {
    color: var(--accent);
    text-decoration: underline;
  }
  .activity-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 40px;
    margin-top: 24px;
  }
  .activity p {
    margin: 8px 0 0;
    font-size: var(--text-ui);
    line-height: 1.8;
    color: var(--ink-2);
  }
  .landing :global(.join) {
    padding: 56px 0 80px;
  }
  .join-text {
    margin: 10px 0 0;
    font-size: var(--text-body);
    line-height: 1.8;
    color: var(--ink-2);
  }
  .join-hint {
    margin: 10px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  @container (max-width: 719px) {
    .landing :global(.abstract) {
      padding: 32px 0;
    }
    .abstract-text {
      font-size: var(--text-body);
    }
    .block {
      padding: 32px 0;
    }
    .seminar,
    .seminar--lead {
      padding: 16px 0;
    }
    .seminar-title {
      font-size: 1.0625rem;
    }
    .seminar--lead .seminar-title {
      font-size: 1.25rem;
    }
    .landing :global(.recent .p-golden__aside) {
      margin-top: 0;
    }
    .activity-grid {
      grid-template-columns: minmax(0, 1fr);
      gap: 20px;
      margin-top: 18px;
    }
    .landing :global(.join) {
      padding: 32px 0 40px;
    }
    .landing :global(.join .p-btn) {
      width: 100%;
      min-height: 50px;
    }
  }
</style>
