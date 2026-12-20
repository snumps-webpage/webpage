<script lang="ts">
  import MemberActivityDialog from "$lib/components/MemberActivityDialog.svelte";
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import DataTable from "$lib/components/paper/DataTable.svelte";
  import Button from "$lib/components/paper/Button.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import type { TableColumn } from "$lib/components/paper/types";
  import {
    MEMBER_STANDING_LABELS,
    MEMBER_VIEWS,
    MEMBER_VIEW_LABELS,
    REGULAR_RECORD_THRESHOLD,
    inMemberView,
    type MemberView,
  } from "$lib/domain/member-activity";

  let { data } = $props();
  let query = $state("");
  let selectedMember = $state<{ id: string; name: string } | null>(null);

  function openActivity(
    event: MouseEvent,
    member: { id: string; name: string },
  ) {
    // Preserve normal links for new tabs, downloads, and JavaScript-free use.
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    selectedMember = member;
  }
  // 기본은 현재 회원(정회원+준회원) 보기 (snumps-webpage/D-000077)
  let view = $state<MemberView>("current");

  const viewMembers = $derived(
    data.members.filter((member) => inMemberView(member.standing, view)),
  );

  const filteredMembers = $derived.by(() => {
    const normalized = query.trim().toLocaleLowerCase("ko-KR");
    if (!normalized) return viewMembers;
    return viewMembers.filter((member) =>
      [
        member.name,
        member.department,
        member.joinedAt ?? "",
        MEMBER_STANDING_LABELS[member.standing],
        ...member.roles.flatMap((role) => [role.term, role.title]),
      ].some((value) => value.toLocaleLowerCase("ko-KR").includes(normalized)),
    );
  });

  const columns: TableColumn[] = [
    { id: "no", label: "No.", mono: true, narrow: "hide" },
    { id: "name", label: "이름", rowHeader: true },
    { id: "standing", label: "지위", narrow: "inline", hideLabel: true },
    { id: "dept", label: "학과", narrow: "inline", hideLabel: true },
    { id: "joined", label: "가입일", mono: true, narrow: "inline" },
    {
      id: "seminars",
      label: "주최 세미나",
      align: "end",
      mono: true,
      narrow: "inline",
    },
    {
      id: "studies",
      label: "주최 스터디",
      align: "end",
      mono: true,
      narrow: "inline",
    },
    { id: "roles", label: "임원 이력" },
  ];

  /** 0은 '—' (D-000068) */
  function countLabel(count: number) {
    return count ? String(count) : "—";
  }

  function joinedLabel(value: string | null) {
    return value
      ? new Date(`${value}T00:00:00`).toLocaleDateString("ko-KR")
      : "기록 없음";
  }
</script>

<svelte:head>
  <title>회원 명단 · 서울대학교 수학문제연구회</title>
  <meta
    name="description"
    content="서울대학교 수학문제연구회 회원의 이름, 학과, 가입일, 임원 이력, 회칙 기준 회원 지위와 세미나·스터디 주최 기록입니다."
  />
</svelte:head>

<PublicPage title="회원 명단" meta="공개 명부">
  {#snippet lead()}
    <p>
      이름·학과·가입일·학기별 직책, 회원 지위와 세미나·스터디 주최, 활동 참석
      기록을 공개합니다. 연락처와 관리자 권한은 포함하지 않습니다. 회원 지위는
      <a href="/about/charter#제5조">회칙</a>을 따릅니다 — 이번 학기에 등록한
      회원은 활동 기록이 {REGULAR_RECORD_THRESHOLD}회 이상이거나 동문이면
      정회원, 아니면 준회원이고, 등록하지 않은 회원은 정회원이었던 적이 있으면
      동문(동문 자격이 박탈된 경우 제외), 아니면 이전 회원입니다. 활동 기록은
      세미나 진행·참석, 4회 이상 진행된 스터디의 과반 참석, 회식·회의 등 동아리
      활동 참석을 세고, 아직 열리지 않은 활동은 세지 않습니다.
    </p>
  {/snippet}
  {#snippet actions()}
    <Button href="/about/executives">역대 회장단</Button>
  {/snippet}

  {#if data.dataAvailable}
    <div class="tools">
      <div class="view-toggle" role="group" aria-label="명단 보기">
        {#each MEMBER_VIEWS as option (option)}
          <button
            type="button"
            class="p-btn view-btn"
            class:p-btn--primary={view === option}
            aria-pressed={view === option}
            onclick={() => (view = option)}>{MEMBER_VIEW_LABELS[option]}</button
          >
        {/each}
      </div>

      <div class="search-panel">
        <label class="p-label" for="public-member-search">명단 검색</label>
        <div class="search-row">
          <input
            id="public-member-search"
            class="p-input"
            type="search"
            bind:value={query}
            placeholder="이름, 학과, 가입일, 지위, 학기 또는 직책"
          />
          <span class="count" aria-live="polite"
            >{filteredMembers.length} / {viewMembers.length}</span
          >
        </div>
      </div>
    </div>

    <DataTable
      {columns}
      rows={filteredMembers}
      rowId={(m) => m.id}
      number={1}
      caption="공개 회원 명부"
      empty="검색 결과가 없습니다."
      class="member-register"
    >
      {#snippet cell(member, col, index)}
        {#if col.id === "no"}{String(index + 1).padStart(3, "0")}
        {:else if col.id === "name"}<a
            href={`/members/${encodeURIComponent(member.id)}`}
            aria-haspopup="dialog"
            onclick={(event) => openActivity(event, member)}>{member.name}</a
          >
        {:else if col.id === "standing"}<Tag
            tone={inMemberView(member.standing, "current")
              ? "accent"
              : "neutral"}>{MEMBER_STANDING_LABELS[member.standing]}</Tag
          >
        {:else if col.id === "dept"}{member.department}
        {:else if col.id === "joined"}<time
            datetime={member.joinedAt ?? undefined}
            >{joinedLabel(member.joinedAt)}</time
          >
        {:else if col.id === "seminars"}{countLabel(member.hostedSeminars)}
        {:else if col.id === "studies"}{countLabel(member.hostedStudies)}
        {:else}
          {#each member.roles as role (`${role.term}-${role.title}`)}
            <span class="role">{role.term} {role.title}</span>
          {:else}
            <span class="muted">—</span>
          {/each}
        {/if}
      {/snippet}
    </DataTable>

    <p class="freshness">
      조회 기준 {new Date(data.generatedAt).toLocaleString("ko-KR")}
    </p>
  {:else}
    <Notice tone="error" role="alert"
      >명단을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</Notice
    >
  {/if}
</PublicPage>

{#if selectedMember}
  {#key selectedMember.id}
    <MemberActivityDialog
      member={selectedMember}
      onClose={() => (selectedMember = null)}
    />
  {/key}
{/if}

<style>
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: 16px 24px;
    margin-bottom: 24px;
  }
  .view-toggle {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .view-btn {
    min-height: 40px;
    padding-inline: 12px;
    border-color: var(--rule);
    font-size: 0.875rem;
    font-weight: 400;
  }
  .view-btn[aria-pressed="true"] {
    border-color: var(--accent);
  }
  .search-panel {
    flex: 1 1 18rem;
    max-width: 26rem;
  }
  .search-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .count {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--meta);
    white-space: nowrap;
  }
  :global(.member-register th a) {
    color: var(--ink);
    text-decoration-color: var(--rule-button);
  }
  :global(.member-register th a:hover) {
    color: var(--accent);
  }
  .role {
    display: inline-block;
    margin-right: 10px;
    white-space: nowrap;
  }
  .muted {
    color: var(--meta);
  }
  .freshness {
    margin: 12px 0 0;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
    text-align: right;
  }
  @media (max-width: 599px) {
    .view-toggle {
      flex-wrap: nowrap;
      overflow-x: auto;
      width: 100%;
      padding-bottom: 4px;
    }
    .view-btn {
      flex: 0 0 auto;
    }
    .search-panel {
      max-width: none;
    }
  }
</style>
