<script lang="ts">
  import { enhance } from "$app/forms";
  import AdminSectionNav from "$lib/components/admin/AdminSectionNav.svelte";
  import MemberRecordSections, {
    type MemberSectionOperation,
  } from "$lib/components/admin/MemberRecordSections.svelte";
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import type { MemberRoleAssignment } from "$lib/domain/members";
  import { MANUSCRIPT, RECORD_ACTIVITY_TYPES } from "$lib/constants";
  import {
    MEMBER_STANDING_LABELS,
    REGULAR_RECORD_THRESHOLD,
    STUDY_MIN_SESSIONS,
  } from "$lib/domain/member-activity";
  import { formatArchiveTerm } from "$lib/domain/public-content";

  let { data } = $props();
  const activity = $derived(data.activity);
  /** 종류별 기록 수 — 기록 종류의 순서대로, 그 밖의 종류는 뒤에. */
  const activityCounts = $derived.by(() => {
    const known = RECORD_ACTIVITY_TYPES as readonly string[];
    const rank = (type: string) => known.indexOf(type) + 1 || known.length + 1;
    return Object.entries(activity.recordsByType).sort(
      ([a], [b]) => rank(a) - rank(b),
    );
  });
  const STORED_STATUS_LABELS = {
    associate: "준회원",
    regular: "정회원",
    withdrawn: "탈퇴",
  } as const;
  const storedLabel = $derived(STORED_STATUS_LABELS[data.member.status]);
  // 탈퇴 회원도 계산 지위(동문·이전 회원)를 '저장 지위 탈퇴' 옆에 보인다 (D-000093)
  const standingLabel = $derived(MEMBER_STANDING_LABELS[data.standing]);

  function activityDate(value: string) {
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(value));
  }
  // The load is the record authority; successful actions re-run it (update()),
  // so the page state is derived and the editable drafts resync afterwards.
  const member = $derived(data.member);
  // $state, not a writable $derived: the rows are edited in place through
  // bind:value, which needs the deep-reactive proxy only $state gives.
  // eslint-disable-next-line svelte/prefer-writable-derived
  let roles = $state<MemberRoleAssignment[]>([]);
  $effect(() => {
    roles = structuredClone($state.snapshot(data.member.roles));
  });
  let roleIssue = $state<string | null>(null);
  let processing = $state<string | null>(null);
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );

  function addRole() {
    roles = [...roles, { term: data.currentTerm, title: "" }];
    roleIssue = null;
  }

  function removeRole(index: number) {
    roles = roles.filter((_, itemIndex) => itemIndex !== index);
    roleIssue = null;
  }

  /** One `26-2 회장` line per role — the ?/setRoles action's wire format. */
  const rolesAsLines = $derived(
    roles.map((role) => `${role.term} ${role.title}`.trim()).join("\n"),
  );

  function handleSection(operation: MemberSectionOperation) {
    if (operation === "memberUpdated") {
      notice = { tone: "success", message: "회원 기본정보를 저장했습니다." };
    }
    if (operation === "statusUpdated") {
      notice = {
        tone: "success",
        message: `회원 지위를 ${member.status === "regular" ? "정회원" : "준회원"}으로 변경했습니다.`,
      };
    }
    if (operation === "alumniRevoked") {
      notice = {
        tone: "success",
        message: "동문 지위를 박탈하고 감사 기록을 남겼습니다.",
      };
    }
    if (operation === "privateInfoUpdated") {
      notice = {
        tone: "success",
        message: "비공개 회원 정보를 저장하고 감사 기록을 남겼습니다.",
      };
    }
    if (operation === "withdrawalHoldUpdated") {
      notice = {
        tone: "success",
        message: member.withdrawal?.holdBy
          ? "탈퇴 정보를 보존 필요 상태로 표시했습니다."
          : "보존 필요 표시를 해제했습니다. 오늘부터 1개월 유예를 다시 계산합니다.",
      };
    }
  }

  function actionEnhancer(kind: "roles" | "admin") {
    processing = kind;
    notice = null;
    if (kind === "roles") roleIssue = null;
    return async ({
      result,
      update,
    }: {
      result: import("@sveltejs/kit").ActionResult;
      update: (options?: {
        reset?: boolean;
        invalidateAll?: boolean;
      }) => Promise<void>;
    }) => {
      processing = null;
      if (result.type === "success") {
        await update({ reset: false });
        if (kind === "roles") {
          notice = {
            tone: "success",
            message: "학기별 직책을 저장하고 감사 기록을 남겼습니다.",
          };
        } else {
          notice = {
            tone: "success",
            message: `관리자 권한을 ${member.isAdmin ? "부여" : "회수"}했습니다.`,
          };
        }
        return;
      }
      const failure =
        result.type === "failure"
          ? (result.data as {
              error?: string;
              message?: string;
              issues?: Record<string, string>;
            })
          : null;
      const detail = failure?.message ?? failure?.error;
      const issues = failure?.issues;
      if (kind === "roles")
        roleIssue = issues?.roles ?? detail ?? "직책을 저장하지 못했습니다.";
      else
        notice = {
          tone: "error",
          message:
            issues?.isAdmin ?? detail ?? "관리자 권한을 변경하지 못했습니다.",
        };
    };
  }
</script>

<svelte:head><title>{member.name} 권한 기록 · SNUMPS 관리자</title></svelte:head
>

<article class="paper-document member-authority-paper">
  <ManuscriptHeader
    title={member.name}
    subtitle="Member Authority Record"
    figure={MANUSCRIPT.FIGURES.ADMIN_MEMBER_DETAIL}
  />
  <AdminSectionNav />

  <div class="member-index">
    <div><span>Department</span><strong>{member.department}</strong></div>
    <div>
      <span>Status</span><strong
        >{{ associate: "준회원", regular: "정회원", withdrawn: "탈퇴" }[
          member.status
        ]}</strong
      >
    </div>
    <div>
      <span>Joined</span><strong
        >{member.joinedAt
          ? new Date(member.joinedAt).toLocaleDateString("ko-KR")
          : "기록 없음"}</strong
      >
    </div>
    <div>
      <span>Admin</span><strong>{member.isAdmin ? "Yes" : "No"}</strong>
    </div>
  </div>

  {#if notice}
    <div class="notice" data-tone={notice.tone} role="status">
      <p>{notice.message}</p>
      <button aria-label="알림 닫기" onclick={() => (notice = null)}>×</button>
    </div>
  {/if}

  {#key member.id}
    <MemberRecordSections {member} onresult={handleSection} />
  {/key}

  <div class="authority-grid">
    <section class="authority-section roles-section">
      <header>
        <div>
          <p>04 · Term Roles</p>
          <h2>학기별 직책</h2>
        </div>
        <button class="paper-btn small" type="button" onclick={addRole}
          >직책 추가</button
        >
      </header>
      <form
        method="POST"
        action="?/setRoles"
        use:enhance={() => actionEnhancer("roles")}
      >
        <input type="hidden" name="roles" value={rolesAsLines} />
        <div class="role-editor">
          {#each roles as role, index (index)}
            <div class="role-row">
              <label>
                <span>학기</span>
                <input
                  aria-label={`${index + 1}번째 직책 학기`}
                  bind:value={role.term}
                  placeholder="26-2"
                />
              </label>
              <label>
                <span>직책</span>
                <input
                  aria-label={`${index + 1}번째 직책 이름`}
                  bind:value={role.title}
                  list="role-titles"
                  placeholder="회장"
                />
              </label>
              <button
                class="remove-role"
                type="button"
                aria-label={`${index + 1}번째 직책 삭제`}
                onclick={() => removeRole(index)}>×</button
              >
            </div>
          {:else}
            <p class="empty-line">등록된 직책이 없습니다.</p>
          {/each}
        </div>
        <datalist id="role-titles">
          {#each data.roleTitles as title (title)}
            <option value={title}></option>
          {/each}
        </datalist>
        {#if roleIssue}<p class="field-error" role="alert">{roleIssue}</p>{/if}
        <footer>
          <p>역할은 권한과 공개 회장단 표시의 단일 원천입니다.</p>
          <button class="paper-btn primary" disabled={processing === "roles"}
            >직책 저장</button
          >
        </footer>
      </form>
    </section>

    <section class="authority-section admin-section">
      <header>
        <div>
          <p>05 · Administrator</p>
          <h2>관리자 권한</h2>
        </div>
      </header>
      <p>
        관리자 권한은 모든 관리자 라우트 접근을 허용합니다. 변경은 감사 기록
        대상입니다.
      </p>
      <form
        method="POST"
        action="?/setAdmin"
        use:enhance={() => actionEnhancer("admin")}
      >
        <input
          type="hidden"
          name="isAdmin"
          value={member.isAdmin ? "false" : "true"}
        />
        <button
          class="paper-btn"
          class:danger={member.isAdmin}
          disabled={processing === "admin" || member.id === data.viewerMemberId}
          onclick={(event) => {
            if (
              member.isAdmin &&
              !confirm("이 회원의 관리자 권한을 회수하시겠습니까?")
            )
              event.preventDefault();
          }}>{member.isAdmin ? "관리자 권한 회수" : "관리자 권한 부여"}</button
        >
      </form>
      {#if member.id === data.viewerMemberId}<p class="locked-note">
          현재 로그인한 관리자의 자기 권한 회수는 차단됩니다.
        </p>{/if}
    </section>
  </div>

  <section class="authority-section activity-section">
    <header>
      <div>
        <p>06 · Activity</p>
        <h2>활동 기록·지위</h2>
      </div>
      <div class="standing-flags">
        <span class="activity-flag" title="회칙 기준 계산 지위"
          >{standingLabel}</span
        >
        {#if standingLabel !== storedLabel}
          <span class="activity-flag muted">저장 지위 {storedLabel}</span>
        {/if}
      </div>
    </header>
    <p class="activity-note">
      이번 학기 등록 {data.registeredThisTerm ? "있음" : "없음"}. 등록한 회원은
      활동 기록 {REGULAR_RECORD_THRESHOLD}회 이상이거나, 저장 지위가
      정회원이거나, 동문 자격이 기록돼 있으면 정회원, 아니면 준회원입니다.
      등록하지 않은 회원과 탈퇴 회원은 기록 {REGULAR_RECORD_THRESHOLD}회
      이상이거나 동문 자격이 기록돼 있으면 동문, 아니면 이전 회원입니다. 동문
      지위가 박탈됐으면 동문 자격으로 보지 않고, 등록하지 않았으면 기록과
      관계없이 이전 회원입니다. 활동 기록은 이미 시작한 활동만 셉니다. 스터디
      세션은 {STUDY_MIN_SESSIONS}회 이상 진행된 스터디의 과반 참석이 1회입니다.
      '공개 면 숨김'은 공개 명단·회원 페이지에서 빠지는 항목이고, 숨김 활동은
      기록에 세지 않습니다.
    </p>
    <div class="records">
      <h3>활동 기록 {activity.records}</h3>
      {#if activityCounts.length}
        <div class="count-row" aria-label="종류별 활동 기록">
          {#each activityCounts as [type, count] (type)}
            <span>{type} {count}</span>
          {/each}
        </div>
      {:else}
        <p class="empty-line">인정된 활동 기록이 없습니다.</p>
      {/if}
    </div>
    <div class="activity-grid">
      <div>
        <h3>주최 세미나 {activity.hostedSeminars.length}</h3>
        <ul>
          {#each activity.hostedSeminars as seminar (seminar.id)}
            <li>
              <span
                >{seminar.title}
                {#if seminar.hidden}<span class="hidden-flag">공개 면 숨김</span
                  >{/if}</span
              >
              <span class="meta">{formatArchiveTerm(seminar.semester)}</span>
            </li>
          {:else}
            <li class="empty-line">없음</li>
          {/each}
        </ul>
      </div>
      <div>
        <h3>주최 스터디 {activity.hostedStudies.length}</h3>
        <ul>
          {#each activity.hostedStudies as study (study.id)}
            <li>
              <span
                >{study.title}
                {#if study.hidden}<span class="hidden-flag">공개 면 숨김</span
                  >{/if}</span
              >
              <span class="meta">{formatArchiveTerm(study.semester)}</span>
            </li>
          {:else}
            <li class="empty-line">없음</li>
          {/each}
        </ul>
      </div>
    </div>
    <div class="attended">
      <h3>참석 활동 {activity.attended.length}</h3>
      <ul>
        {#each activity.attended as item (item.id)}
          <li>
            <span
              >{item.title}
              {#if item.hidden}<span class="hidden-flag">공개 면 숨김</span
                >{/if}{#if item.upcoming}<!-- 아직 열리지 않은 활동 — 기록 수에 들지 않는다(D-000113) --><span
                  class="upcoming-flag">예정</span
                >{/if}</span
            >
            <span class="meta"
              >{item.type} ·
              <time datetime={item.start}>{activityDate(item.start)}</time
              ></span
            >
          </li>
        {:else}
          <li class="empty-line">참석한 활동 기록이 없습니다.</li>
        {/each}
      </ul>
    </div>
  </section>

  <footer class="page-footer">
    <a href="/admin/members" class="paper-btn">회원 목록</a>
  </footer>
</article>

<style>
  .member-authority-paper {
    width: min(100%, 1180px);
  }
  .member-index {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin-bottom: 1rem;
    border: 1px solid var(--latex-rule);
  }
  .member-index div {
    display: grid;
    gap: 0.2rem;
    padding: 0.65rem 0.75rem;
    border-right: 1px solid var(--latex-rule);
  }
  .member-index div:last-child {
    border-right: 0;
  }
  .member-index span,
  .authority-section header p,
  .role-row label > span {
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .member-index strong {
    font-size: 0.8rem;
    font-weight: 560;
  }
  .notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--latex-rule);
    border-left: 4px solid var(--latex-text);
  }
  .notice[data-tone="error"] {
    border-left-color: var(--latex-accent);
    color: var(--latex-accent);
  }
  .notice p {
    margin: 0;
    font-size: 0.8rem;
  }
  .notice button {
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .authority-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(18rem, 0.65fr);
    gap: 0.8rem;
    align-items: start;
  }
  .authority-section {
    border: 1px solid var(--latex-rule);
  }
  .authority-section > header {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: 0.7rem;
    padding: 0.7rem 0.8rem;
    border-bottom: 2px solid var(--latex-rule);
  }
  .authority-section header p,
  .authority-section h2,
  .authority-section > p {
    margin: 0;
  }
  .authority-section header p {
    color: var(--latex-accent);
  }
  .authority-section h2 {
    margin-top: 0.15rem;
    font-size: 1.05rem;
    font-weight: 570;
  }
  .roles-section {
    grid-row: span 2;
  }
  .roles-section form {
    padding: 0.8rem;
  }
  .role-editor {
    display: grid;
    gap: 0.45rem;
  }
  .role-row {
    display: grid;
    grid-template-columns: 0.65fr 1fr auto;
    gap: 0.4rem;
    align-items: end;
  }
  .role-row label {
    display: grid;
    gap: 0.25rem;
  }
  .remove-role {
    width: 2.25rem;
    height: 2.25rem;
    border: 1px solid var(--latex-rule);
    background: transparent;
    color: var(--latex-accent);
    cursor: pointer;
    font-size: 1rem;
  }
  .empty-line {
    margin: 0;
    color: var(--latex-muted);
    font-size: 0.76rem;
  }
  .roles-section footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-top: 0.8rem;
    padding-top: 0.7rem;
    border-top: 1px solid var(--latex-rule);
  }
  .roles-section footer p,
  .admin-section > p,
  .locked-note {
    margin: 0;
    color: var(--latex-muted);
    font-size: 0.72rem;
    line-height: 1.55;
  }
  .field-error {
    display: block;
    margin: 0.4rem 0 0;
    color: var(--latex-accent);
    font-size: 0.72rem;
    font-weight: 650;
  }
  .admin-section > p,
  .admin-section form,
  .locked-note {
    margin: 0.8rem;
  }
  .activity-section {
    margin-top: 0.8rem;
  }
  .activity-flag {
    padding: 0.2rem 0.4rem;
    border: 1px solid var(--latex-text);
    font-size: 0.68rem;
    font-weight: 650;
    white-space: nowrap;
  }
  .standing-flags {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.3rem;
  }
  .records {
    padding: 0.8rem 0.8rem 0;
  }
  .activity-flag.muted {
    border-color: var(--latex-rule);
    color: var(--latex-muted);
  }
  .activity-note {
    margin: 0;
    padding: 0.7rem 0.8rem 0;
    color: var(--latex-muted);
    font-size: 0.72rem;
    line-height: 1.55;
  }
  .activity-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.8rem;
    padding: 0.8rem;
  }
  .attended {
    padding: 0 0.8rem 0.8rem;
  }
  .activity-section h3 {
    margin: 0 0 0.4rem;
    font-size: 0.82rem;
    font-weight: 600;
  }
  .activity-section ul {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--latex-rule);
  }
  .activity-section li {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.45rem 0.6rem;
    border-bottom: 1px solid var(--latex-rule);
    font-size: 0.76rem;
  }
  .activity-section li:last-child {
    border-bottom: 0;
  }
  .activity-section .meta {
    flex-shrink: 0;
    color: var(--latex-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    text-align: right;
  }
  .activity-section .empty-line {
    display: block;
  }
  .count-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-bottom: 0.45rem;
  }
  .count-row span {
    padding: 0.2rem 0.35rem;
    background: color-mix(in srgb, var(--latex-rule) 12%, transparent);
    font-size: 0.66rem;
  }
  .upcoming-flag {
    margin-left: 0.35rem;
    padding: 0.08rem 0.3rem;
    border: 1px solid var(--latex-rule);
    color: var(--latex-muted);
    font-size: 0.58rem;
    white-space: nowrap;
  }
  .hidden-flag {
    margin-left: 0.35rem;
    padding: 0.08rem 0.3rem;
    border: 1px solid var(--latex-accent);
    color: var(--latex-accent);
    font-size: 0.58rem;
    white-space: nowrap;
  }
  .page-footer {
    display: flex;
    margin-top: 1rem;
    padding-top: 0.8rem;
    border-top: 1px solid var(--latex-rule);
  }
  @media (max-width: 780px) {
    .member-index {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .member-index div:nth-child(2) {
      border-right: 0;
    }
    .member-index div:nth-child(-n + 2) {
      border-bottom: 1px solid var(--latex-rule);
    }
    .authority-grid {
      grid-template-columns: 1fr;
    }
    .roles-section {
      grid-column: auto;
      grid-row: auto;
    }
    .activity-grid {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 540px) {
    .role-row {
      grid-template-columns: 1fr auto;
    }
    .role-row label:nth-child(2) {
      grid-column: 1;
    }
    .role-row .remove-role {
      grid-column: 2;
      grid-row: 1 / span 2;
      align-self: stretch;
      height: auto;
    }
    .roles-section footer {
      align-items: stretch;
      flex-direction: column;
    }
    .activity-section li {
      flex-direction: column;
      gap: 0.15rem;
    }
    .activity-section .meta {
      text-align: left;
    }
  }
</style>
