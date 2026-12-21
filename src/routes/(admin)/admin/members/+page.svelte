<script lang="ts">
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import DataTable from "$lib/components/paper/DataTable.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import type { TableColumn } from "$lib/components/paper/types";
  import type { AdminMemberListItem } from "$lib/domain/members";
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

  const columns: TableColumn[] = [
    { id: "name", label: "이름", rowHeader: true },
    { id: "department", label: "학과" },
    { id: "standing", label: "지위", narrow: "inline", hideLabel: true },
    { id: "status", label: "저장 지위" },
    { id: "roles", label: "직책" },
    { id: "joined", label: "가입", mono: true },
    { id: "open", label: "권한", align: "end", hideLabel: true },
  ];

  function statusLabel(status: AdminMemberListItem["status"]) {
    return { associate: "준회원", regular: "정회원", withdrawn: "탈퇴" }[
      status
    ];
  }
</script>

<svelte:head><title>회원·역할 관리 · SNUMPS 관리자</title></svelte:head>

<article class="admin-members">
  <PageHead
    title="회원·역할 관리"
    meta={`표 1 · ${data.currentTerm} 기준 · ${data.members.length}명`}
  >
    {#snippet lead()}
      <p>
        직책과 관리자 권한은 회원 데이터에서 관리합니다. 이름 비교나 하드코딩된
        권한은 사용하지 않습니다.
      </p>
    {/snippet}
    {#snippet actions()}
      <a href="/admin" class="p-btn">전체 관리자 화면</a>
    {/snippet}
  </PageHead>

  <div class="p-body">
    <form
      class="roster-export"
      method="GET"
      action="/api/admin/members-export"
      aria-label="회원 명부 엑셀"
    >
      <label class="p-label" for="roster-term">명부 엑셀</label>
      <div class="roster-row">
        <select id="roster-term" name="term" class="p-select">
          {#each data.exportTerms as term (term)}
            <option value={term} selected={term === data.currentTerm}
              >{term} 등록 회원</option
            >
          {/each}
          <option value="all">전체 회원(동문 포함)</option>
        </select>
        <button type="submit" class="p-btn p-btn--outline">내려받기</button>
      </div>
      <p class="p-hint">
        이름·학과·이메일·전화번호·학번이 들어 있습니다. 탈퇴 회원은 빠지고,
        내려받을 때마다 감사 기록이 남습니다. 파일 공유 범위에 주의해 주세요.
      </p>
    </form>

    <div class="p-toolbar member-toolbar">
      <div class="p-seg" role="group" aria-label="회원 보기">
        {#each MEMBER_VIEWS as option (option)}
          <button
            type="button"
            aria-pressed={view === option}
            onclick={() => (view = option)}>{MEMBER_VIEW_LABELS[option]}</button
          >
        {/each}
      </div>
      <div class="member-search">
        <label class="p-label" for="member-search">회원 검색</label>
        <div class="search-row">
          <input
            id="member-search"
            class="p-input"
            type="search"
            bind:value={query}
            placeholder="이름, 학과, 지위, 학기 또는 직책"
          />
          <span class="p-count"
            >{filteredMembers.length} / {viewMembers.length}</span
          >
        </div>
      </div>
    </div>

    <section class="member-list" aria-label="회원 목록">
      <DataTable
        {columns}
        rows={filteredMembers}
        rowId={(member) => member.id}
        label="회원 목록"
        empty="검색 조건에 맞는 회원이 없습니다."
      >
        {#snippet cell(member, column)}
          {#if column.id === "name"}
            <a class="member-name" href={`/admin/members/${member.id}`}
              >{member.name}</a
            >
          {:else if column.id === "department"}
            {member.department}
          {:else if column.id === "standing"}
            <Tag
              tone={inMemberView(member.standing, "current")
                ? "accent"
                : "muted"}
              ><span title="회칙 기준 계산 지위"
                >{MEMBER_STANDING_LABELS[member.standing]}</span
              ></Tag
            >
          {:else if column.id === "status"}
            {statusLabel(member.status)}
          {:else if column.id === "roles"}
            <span class="roles">
              {#each member.roles as role (`${role.term}-${role.title}`)}
                <span class="role"
                  ><span class="p-mono">{role.term}</span> {role.title}</span
                >
              {:else}
                <span class="muted">직책 없음</span>
              {/each}
            </span>
          {:else if column.id === "joined"}
            {member.joinedAt
              ? new Date(member.joinedAt).toLocaleDateString("ko-KR")
              : "기록 없음"}
          {:else if column.id === "open"}
            <span class="open-cell">
              {#if member.isAdmin}<span class="admin-mark p-mono">ADMIN</span
                >{/if}
              <a class="open-link" href={`/admin/members/${member.id}`}
                >권한 기록 열기</a
              >
            </span>
          {/if}
        {/snippet}
      </DataTable>
      <p class="p-hint view-note">
        지위는 회칙 기준 계산 지위입니다(이번 학기 등록과 활동 기록). 저장
        지위는 회원 데이터에 저장된 값입니다. 탈퇴 회원은 동문 또는 이전
        회원으로 계산합니다.
      </p>
    </section>

    <p class="p-meta stamp">
      데이터 기준 {new Date(data.generatedAt).toLocaleString("ko-KR")}
    </p>
  </div>
</article>

<style>
  .roster-export {
    max-width: 34rem;
    margin-bottom: 24px;
  }
  .roster-row,
  .search-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .roster-row select {
    flex: 1;
  }
  .member-search {
    flex: 0 1 22rem;
    min-width: 0;
  }
  .search-row input {
    flex: 1;
    min-width: 0;
  }
  .search-row .p-count {
    flex: none;
  }
  .member-name {
    font-family: var(--font-serif);
    font-weight: 600;
    text-decoration: none;
  }
  .member-name:hover {
    text-decoration: underline;
  }
  .muted {
    color: var(--meta);
  }
  .roles {
    display: flex;
    flex-wrap: wrap;
    gap: 0 12px;
    min-width: 0;
  }
  .role {
    white-space: nowrap;
  }
  .open-cell {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: flex-end;
    gap: 4px 12px;
    white-space: nowrap;
  }
  .admin-mark {
    font-size: var(--text-xs);
    color: var(--accent);
  }
  .open-link {
    font-size: var(--text-sm);
  }
  .view-note {
    margin-top: 12px;
  }
  .stamp {
    margin-top: 24px;
    text-align: right;
  }
  @media (max-width: 599px) {
    .member-search {
      flex-basis: 100%;
    }
    .p-seg {
      flex-wrap: nowrap;
      overflow-x: auto;
      padding-bottom: 4px;
    }
    .p-seg > button {
      flex: none;
    }
  }
</style>
