<script lang="ts">
  import Sheet from "$lib/components/paper/Sheet.svelte";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import { RECORD_ACTIVITY_TYPES } from "$lib/constants";
  import {
    MEMBER_STANDING_LABELS,
    inMemberView,
  } from "$lib/domain/member-activity";
  import { formatArchiveTerm } from "$lib/domain/public-content";
  import { formatKstShortDate } from "$lib/domain/date-format";

  import type { PageData } from "../../routes/(public)/members/[id]/$types";

  let { data, embedded = false }: { data: PageData; embedded?: boolean } =
    $props();
  const member = $derived(data.member);
  const activity = $derived(data.activity);
  const standing = $derived(data.standing);

  /** 종류별 기록 수 — 기록 종류의 순서대로, 그 밖의 종류는 뒤에. */
  const counts = $derived.by(() => {
    const known = RECORD_ACTIVITY_TYPES as readonly string[];
    return Object.entries(activity.recordsByType).sort(
      ([a], [b]) =>
        (known.indexOf(a) + 1 || known.length + 1) -
        (known.indexOf(b) + 1 || known.length + 1),
    );
  });

  function joinedLabel(value: string | null) {
    return value
      ? new Date(`${value}T00:00:00`).toLocaleDateString("ko-KR")
      : "기록 없음";
  }

  const dateLabel = formatKstShortDate;
</script>

{#snippet record()}
  <PageHead
    title={member.name}
    meta="회원 기록 · {MEMBER_STANDING_LABELS[standing]}"
    class="record-head"
  />
  <Golden asideLabel="회원 정보" asideFirst class="record-body">
    <section class="record-section" aria-labelledby="r-seminars">
      <SectionHeading number="§1" id="r-seminars" size="md"
        >주최 세미나</SectionHeading
      >
      {#if activity.hostedSeminars.length}
        <ul class="record-list">
          {#each activity.hostedSeminars as seminar (seminar.id)}
            <li>
              <a href={`/archive/seminars/${seminar.id}`}>{seminar.title}</a>
              <span>{formatArchiveTerm(seminar.semester)}</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="empty">주최한 세미나 기록이 없습니다.</p>
      {/if}
    </section>

    <section class="record-section" aria-labelledby="r-studies">
      <SectionHeading number="§2" id="r-studies" size="md"
        >주최 스터디</SectionHeading
      >
      {#if activity.hostedStudies.length}
        <ul class="record-list">
          {#each activity.hostedStudies as study (study.id)}
            <li>
              <span class="record-title">{study.title}</span>
              <span>{formatArchiveTerm(study.semester)}</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="empty">주최한 스터디 기록이 없습니다.</p>
      {/if}
    </section>

    <section class="record-section" aria-labelledby="r-attended">
      <SectionHeading number="§3" id="r-attended" size="md"
        >참석 활동</SectionHeading
      >
      {#if activity.attended.length}
        <p class="section-note">
          출석 명단에 오른 활동 {activity.attended.length}건입니다. 활동 기록은
          회칙에 따라 따로 셉니다 — 스터디는 4회 이상 진행된 스터디의 과반
          참석이 1회, 세미나는 진행만 해도 1회이고, 아직 열리지 않은 활동은 세지
          않습니다.
        </p>
        <ul class="record-list">
          {#each activity.attended as item (item.id)}
            <li>
              <span class="record-title"
                >{item.title}
                {#if item.upcoming}<!-- 아직 열리지 않은 활동 — 기록 수에 들지 않는다(D-000113) --><Tag
                    tone="muted"
                    class="upcoming-flag">예정</Tag
                  >{/if}</span
              >
              <span
                >{item.type} ·
                <time datetime={item.start}>{dateLabel(item.start)}</time></span
              >
            </li>
          {/each}
        </ul>
      {:else}
        <p class="empty">참석한 활동 기록이 없습니다.</p>
      {/if}
    </section>

    {#if !embedded}<p class="back">
        <a class="p-more" href="/members">← 회원 명단</a>
      </p>{/if}
    <p class="freshness">
      조회 기준 {new Date(data.generatedAt).toLocaleString("ko-KR")}
    </p>

    {#snippet aside()}
      <dl class="metadata">
        <dt>학과</dt>
        <dd>{member.department || "기록 없음"}</dd>
        <dt>가입일</dt>
        <dd>{joinedLabel(member.joinedAt)}</dd>
        <dt>지위</dt>
        <dd>
          <Tag tone={inMemberView(standing, "current") ? "accent" : "neutral"}
            >{MEMBER_STANDING_LABELS[standing]}</Tag
          >
        </dd>
        <dt>활동 기록</dt>
        <dd>
          전체 <span class="num">{activity.records}</span>
          {#each counts as [type, count] (type)}
            <span class="count-item"
              >{type} <span class="num">{count}</span></span
            >
          {/each}
        </dd>
        <dt>임원 이력</dt>
        <dd>
          {#each member.roles as role (`${role.term}-${role.title}`)}
            <span class="count-item">{role.term} {role.title}</span>
          {:else}
            <span class="muted">—</span>
          {/each}
        </dd>
      </dl>
    {/snippet}
  </Golden>
{/snippet}

{#if embedded}
  <article class="embedded">{@render record()}</article>
{:else}
  <Sheet as="article">{@render record()}</Sheet>
{/if}

<style>
  .embedded {
    padding: 20px 20px 24px;
    container-type: inline-size;
  }
  .embedded :global(.record-head .p-head__title) {
    font-size: 1.75rem;
  }
  :global(.record-body) {
    margin-top: 28px;
  }
  .record-section + .record-section {
    margin-top: 32px;
  }
  .section-note {
    margin: 8px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .record-list {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--rule);
  }
  .record-list li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 16px;
    padding: 10px 0;
    border-bottom: 1px solid var(--rule);
    font-size: var(--text-ui);
  }
  .record-list a,
  .record-title {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .record-list li > span:last-child {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
    text-align: right;
  }
  .record-title :global(.upcoming-flag) {
    margin-left: 6px;
  }
  .empty {
    margin: 10px 0 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--meta);
  }
  .back {
    margin: 32px 0 0;
  }
  .freshness {
    margin: 12px 0 0;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
    text-align: right;
  }
  .metadata {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 8px 14px;
    margin: 0;
  }
  .metadata dt {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.9;
    color: var(--meta);
  }
  .metadata dd {
    margin: 0;
    color: var(--ink-2);
  }
  .num {
    font-family: var(--font-mono);
  }
  .count-item {
    display: inline-block;
    margin-left: 8px;
    white-space: nowrap;
  }
  .metadata dd > .count-item:first-child {
    margin-left: 0;
  }
  .muted {
    color: var(--meta);
  }
  @container (max-width: 559px) {
    .record-list li {
      flex-direction: column;
      gap: 2px;
    }
    .record-list li > span:last-child {
      text-align: left;
    }
  }
</style>
