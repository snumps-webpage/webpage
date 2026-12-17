<script lang="ts">
  import AdminSectionNav from "$lib/components/admin/AdminSectionNav.svelte";
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import type { AdminMemberListItem } from "$lib/domain/members";
  import { MANUSCRIPT } from "$lib/constants";
  import {
    MEMBER_STANDING_LABELS,
    MEMBER_VIEWS,
    MEMBER_VIEW_LABELS,
    inMemberView,
    type MemberView,
  } from "$lib/domain/member-activity";

  let { data } = $props();
  let query = $state("");
  // 관리자 목록의 기본은 전체 (snumps-webpage/D-000065·077)
  let view = $state<MemberView>("all");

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
        member.status,
        statusLabel(member.status),
        MEMBER_STANDING_LABELS[member.standing],
        ...member.roles.flatMap((role) => [role.term, role.title]),
      ].some((value) => value.toLocaleLowerCase("ko-KR").includes(normalized)),
    );
  });

  function statusLabel(status: AdminMemberListItem["status"]) {
    return { associate: "준회원", regular: "정회원", withdrawn: "탈퇴" }[
      status
    ];
  }
</script>

<svelte:head><title>회원·역할 관리 · SNUMPS 관리자</title></svelte:head>

<article class="paper-document admin-members-paper">
  <ManuscriptHeader
    title="회원·역할 관리"
    subtitle="Member and Role Index"
    figure={MANUSCRIPT.FIGURES.ADMIN_MEMBERS}
  />
  <AdminSectionNav />

  <div class="page-toolbar">
    <p>
      직책과 관리자 권한은 회원 데이터에서 관리합니다. 이름 비교나 하드코딩된
      권한은 사용하지 않습니다.
    </p>
    <a href="/admin" class="paper-btn">전체 관리자 화면</a>
  </div>

  <div class="view-toggle" role="group" aria-label="회원 보기">
    {#each MEMBER_VIEWS as option (option)}
      <button
        type="button"
        class="paper-btn small"
        class:primary={view === option}
        aria-pressed={view === option}
        onclick={() => (view = option)}>{MEMBER_VIEW_LABELS[option]}</button
      >
    {/each}
  </div>
  <p class="view-note">
    지위 배지는 회칙 기준 계산 지위입니다(이번 학기 등록과 활동 기록). 카드 위쪽
    글자는 저장된 지위입니다. 탈퇴 회원은 동문 또는 이전 회원으로 계산합니다.
  </p>

  <form
    class="roster-export"
    method="GET"
    action="/api/admin/members-export"
    aria-label="회원 명부 엑셀"
  >
    <label class="paper-label" for="roster-term">명부 엑셀</label>
    <select id="roster-term" name="term">
      {#each data.exportTerms as term (term)}
        <option value={term} selected={term === data.currentTerm}
          >{term} 등록 회원</option
        >
      {/each}
      <option value="all">전체 회원(동문 포함)</option>
    </select>
    <button type="submit" class="paper-btn small">내려받기</button>
    <small
      >이름·학과·이메일·전화번호·학번이 들어 있습니다. 탈퇴 회원은 빠지고,
      내려받을 때마다 감사 기록이 남습니다. 파일 공유 범위에 주의해 주세요.</small
    >
  </form>

  <section class="member-index">
    <label class="paper-label" for="member-search">회원 검색</label>
    <input
      id="member-search"
      type="search"
      bind:value={query}
      placeholder="이름, 학과, 지위, 학기 또는 직책"
    />
    <span>{filteredMembers.length} / {viewMembers.length}</span>
  </section>

  <section class="member-list" aria-label="회원 목록">
    {#each filteredMembers as member (member.id)}
      <article class="member-card">
        <header>
          <div>
            <p>{statusLabel(member.status)} · {member.department}</p>
            <h2>{member.name}</h2>
          </div>
          <div class="badges">
            <span
              class="badge standing"
              class:current={inMemberView(member.standing, "current")}
              title="회칙 기준 계산 지위"
              >{MEMBER_STANDING_LABELS[member.standing]}</span
            >
            {#if member.isAdmin}<span class="badge admin">Admin</span>{/if}
          </div>
        </header>
        <div class="role-list">
          {#each member.roles as role (`${role.term}-${role.title}`)}
            <span>{role.term} · {role.title}</span>
          {:else}
            <span class="empty-role">직책 없음</span>
          {/each}
        </div>
        <footer>
          <span
            >가입 {member.joinedAt
              ? new Date(member.joinedAt).toLocaleDateString("ko-KR")
              : "기록 없음"}</span
          >
          <a
            class="paper-btn primary small"
            href={`/admin/members/${member.id}`}>권한 기록 열기</a
          >
        </footer>
      </article>
    {:else}
      <p class="empty-state">검색 조건에 맞는 회원이 없습니다.</p>
    {/each}
  </section>

  <p class="freshness">
    데이터 기준 {new Date(data.generatedAt).toLocaleString("ko-KR")}
  </p>
</article>

<style>
  .admin-members-paper {
    width: min(100%, 1120px);
  }
  .page-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
    padding-bottom: 0.8rem;
    border-bottom: 1px solid var(--latex-rule);
  }
  .page-toolbar p {
    max-width: 48rem;
    margin: 0;
    color: var(--latex-muted);
    font-size: 0.84rem;
    line-height: 1.6;
  }
  .view-toggle {
    display: flex;
    gap: 0.4rem;
    margin-bottom: 0.6rem;
  }
  .roster-export {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin: 0.75rem 0;
  }
  .roster-export small {
    flex-basis: 100%;
    opacity: 0.75;
  }
  .member-index {
    position: relative;
    margin-bottom: 0.9rem;
    padding: 0.85rem;
    border: 1px solid var(--latex-rule);
  }
  .member-index input {
    width: 100%;
    margin-top: 0.3rem;
    padding-right: 5rem;
  }
  .member-index > span {
    position: absolute;
    right: 1.45rem;
    bottom: 1.55rem;
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
  }
  .member-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }
  .member-card {
    display: grid;
    gap: 0.75rem;
    padding: 0.9rem;
    border: 1px solid var(--latex-rule);
  }
  .member-card header,
  .member-card footer {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .member-card header p,
  .member-card h2,
  .freshness {
    margin: 0;
  }
  .member-card header p,
  .member-card footer > span,
  .freshness {
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .member-card h2 {
    margin-top: 0.18rem;
    font-size: 1.1rem;
    font-weight: 570;
  }
  .badges {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.3rem;
  }
  .badge {
    padding: 0.2rem 0.35rem;
    border: 1px solid var(--latex-rule);
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.53rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .badge.standing.current {
    border-color: var(--latex-accent);
    color: var(--latex-accent);
  }
  .view-note {
    margin: 0 0 0.6rem;
    color: var(--latex-muted);
    font-size: 0.72rem;
  }
  .badge.admin {
    border-color: var(--latex-text);
    color: var(--latex-text);
  }
  .role-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    min-height: 1.55rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--latex-rule);
  }
  .role-list span {
    padding: 0.28rem 0.4rem;
    background: color-mix(in srgb, var(--latex-rule) 12%, transparent);
    font-size: 0.68rem;
  }
  .role-list .empty-role {
    color: var(--latex-muted);
    background: transparent;
  }
  .member-card footer {
    align-items: center;
  }
  .empty-state {
    grid-column: 1 / -1;
    margin: 0;
    padding: 1.5rem;
    border: 1px dashed var(--latex-rule);
    color: var(--latex-muted);
    text-align: center;
  }
  .freshness {
    margin-top: 1rem;
    text-align: right;
  }
  @media (max-width: 760px) {
    .page-toolbar {
      align-items: stretch;
      flex-direction: column;
    }
    .page-toolbar a {
      width: 100%;
    }
    .view-toggle .paper-btn {
      flex: 1;
    }
    .member-list {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 460px) {
    .member-card header,
    .member-card footer {
      align-items: stretch;
      flex-direction: column;
    }
    .badges {
      justify-content: flex-start;
    }
    .member-card footer a {
      width: 100%;
    }
  }
</style>
