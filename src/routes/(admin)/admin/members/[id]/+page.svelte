<script lang="ts">
  import { enhance } from "$app/forms";
  import MemberRecordSections, {
    type MemberSectionOperation,
  } from "$lib/components/admin/MemberRecordSections.svelte";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import type { MemberRoleAssignment } from "$lib/domain/members";
  import { RECORD_ACTIVITY_TYPES } from "$lib/constants";
  import {
    MEMBER_STANDING_LABELS,
    REGULAR_RECORD_THRESHOLD,
    STUDY_MIN_SESSIONS,
  } from "$lib/domain/member-activity";
  import { formatArchiveTerm } from "$lib/domain/public-content";
  import { formatKstShortDate as activityDate } from "$lib/domain/date-format";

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

<article class="member-authority">
  <PageHead title={member.name} meta={`회원 권한 기록 · ${member.department}`}>
    {#snippet actions()}
      <a href="/admin/members" class="p-btn">회원 목록</a>
    {/snippet}
  </PageHead>

  <div class="p-body">
    <dl class="p-figures member-index">
      <div>
        <dt>학과</dt>
        <dd>{member.department}</dd>
      </div>
      <div>
        <dt>저장 지위</dt>
        <dd>
          {{ associate: "준회원", regular: "정회원", withdrawn: "탈퇴" }[
            member.status
          ]}
        </dd>
      </div>
      <div>
        <dt>가입</dt>
        <dd>
          {member.joinedAt
            ? new Date(member.joinedAt).toLocaleDateString("ko-KR")
            : "기록 없음"}
        </dd>
      </div>
      <div>
        <dt>관리자</dt>
        <dd>{member.isAdmin ? "예" : "아니요"}</dd>
      </div>
    </dl>

    {#if notice}
      <div class="flash" data-tone={notice.tone} role="status">
        <p>{notice.message}</p>
        <button
          class="p-btn p-btn--quiet p-btn--sm"
          aria-label="알림 닫기"
          onclick={() => (notice = null)}>×</button
        >
      </div>
    {/if}

    {#key member.id}
      <MemberRecordSections {member} onresult={handleSection} />
    {/key}

    <div class="authority-grid">
      <section class="authority-section roles-section">
        <header class="section-head">
          <SectionHeading number="§4" size="md">학기별 직책</SectionHeading>
          <button class="p-btn p-btn--sm" type="button" onclick={addRole}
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
                <label class="p-control">
                  <span class="p-label">학기</span>
                  <input
                    class="p-input p-input--sm"
                    aria-label={`${index + 1}번째 직책 학기`}
                    bind:value={role.term}
                    placeholder="26-2"
                  />
                </label>
                <label class="p-control">
                  <span class="p-label">직책</span>
                  <input
                    class="p-input p-input--sm"
                    aria-label={`${index + 1}번째 직책 이름`}
                    bind:value={role.title}
                    list="role-titles"
                    placeholder="회장"
                  />
                </label>
                <button
                  class="p-btn p-btn--quiet remove-role"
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
          {#if roleIssue}<p class="p-error field-error" role="alert">
              {roleIssue}
            </p>{/if}
          <footer>
            <p>역할은 권한과 공개 회장단 표시의 단일 원천입니다.</p>
            <button
              class="p-btn p-btn--primary"
              disabled={processing === "roles"}>직책 저장</button
            >
          </footer>
        </form>
      </section>

      <section class="authority-section admin-section">
        <header class="section-head">
          <SectionHeading number="§5" size="md">관리자 권한</SectionHeading>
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
            class="p-btn"
            class:p-btn--danger={member.isAdmin}
            disabled={processing === "admin" ||
              member.id === data.viewerMemberId}
            onclick={(event) => {
              if (
                member.isAdmin &&
                !confirm("이 회원의 관리자 권한을 회수하시겠습니까?")
              )
                event.preventDefault();
            }}
            >{member.isAdmin ? "관리자 권한 회수" : "관리자 권한 부여"}</button
          >
        </form>
        {#if member.id === data.viewerMemberId}<p class="locked-note">
            현재 로그인한 관리자의 자기 권한 회수는 차단됩니다.
          </p>{/if}
      </section>
    </div>

    <section class="authority-section activity-section">
      <header class="section-head">
        <SectionHeading number="§6" size="md">활동 기록·지위</SectionHeading>
        <div class="standing-flags">
          <span
            class="p-tag p-tag--accent activity-flag"
            title="회칙 기준 계산 지위">{standingLabel}</span
          >
          {#if standingLabel !== storedLabel}
            <span class="p-tag p-tag--muted activity-flag"
              >저장 지위 {storedLabel}</span
            >
          {/if}
        </div>
      </header>
      <p class="activity-note">
        이번 학기 등록 {data.registeredThisTerm ? "있음" : "없음"}. 등록한
        회원은 활동 기록 {REGULAR_RECORD_THRESHOLD}회 이상이거나, 저장 지위가
        정회원이거나, 동문 자격이 기록돼 있으면 정회원, 아니면 준회원입니다.
        등록하지 않은 회원과 탈퇴 회원은 기록 {REGULAR_RECORD_THRESHOLD}회
        이상이거나 동문 자격이 기록돼 있으면 동문, 아니면 이전 회원입니다. 동문
        지위가 박탈됐으면 동문 자격으로 보지 않고, 등록하지 않았으면 기록과
        관계없이 이전 회원입니다. 활동 기록은 이미 시작한 활동만 셉니다. 스터디
        세션은 {STUDY_MIN_SESSIONS}회 이상 진행된 스터디의 과반 참석이
        1회입니다. '공개 면 숨김'은 공개 명단·회원 페이지에서 빠지는 항목이고,
        숨김 활동은 기록에 세지 않습니다.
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
                  {#if seminar.hidden}<span
                      class="p-tag p-tag--muted hidden-flag">공개 면 숨김</span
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
                  {#if study.hidden}<span class="p-tag p-tag--muted hidden-flag"
                      >공개 면 숨김</span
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
                {#if item.hidden}<span class="p-tag p-tag--muted hidden-flag"
                    >공개 면 숨김</span
                  >{/if}{#if item.upcoming}<!-- 아직 열리지 않은 활동 — 기록 수에 들지 않는다(D-000113) --><span
                    class="p-tag p-tag--warn upcoming-flag">예정</span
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
  </div>
</article>

<style>
  .member-index {
    margin-bottom: 32px;
  }
  .member-index dd {
    font-family: var(--font-sans);
    font-size: 1.0625rem;
  }
  .flash {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 24px;
    padding: 6px 8px 6px 16px;
    border: 1px solid var(--success-rule);
    border-left: 2px solid var(--success-ink);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--success-ink);
  }
  .flash[data-tone="error"] {
    border-color: var(--danger-rule);
    border-left-color: var(--danger-ink);
    color: var(--danger-ink);
  }
  .flash p {
    margin: 0;
  }
  .flash button {
    color: currentColor;
    font-size: 1.25rem;
  }
  .authority-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
    gap: 40px;
    align-items: start;
    margin-bottom: 48px;
  }
  .authority-section {
    min-width: 0;
    font-family: var(--font-sans);
  }
  .section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding-bottom: 10px;
    border-bottom: 2px solid var(--rule-strong);
  }
  .authority-section > p,
  .locked-note,
  .activity-note {
    margin: 14px 0 0;
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .authority-section form {
    display: grid;
    gap: 14px;
    padding-top: 14px;
  }
  .role-editor {
    display: grid;
    gap: 8px;
  }
  .role-row {
    display: grid;
    grid-template-columns: minmax(5rem, 0.6fr) minmax(0, 1fr) auto;
    align-items: end;
    gap: 10px;
  }
  .remove-role {
    font-size: 1.25rem;
  }
  .empty-line {
    margin: 0;
    font-size: 0.875rem;
    color: var(--meta);
  }
  .authority-section footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-top: 14px;
    padding-bottom: 1.7rem;
    border-top: 1px solid var(--rule);
  }
  .authority-section footer p {
    flex: 1 1 14rem;
    margin: 0;
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  .standing-flags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .records {
    margin-top: 20px;
  }
  .activity-section h3 {
    margin: 0 0 8px;
    font-family: var(--font-serif);
    font-size: 1rem;
    font-weight: 600;
  }
  .count-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    font-size: 0.875rem;
  }
  .activity-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
    gap: 24px 40px;
    margin-top: 24px;
  }
  .attended {
    margin-top: 24px;
  }
  .activity-section ul {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--rule-strong);
  }
  .activity-section li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 12px;
    padding: 8px 0;
    border-bottom: 1px solid var(--rule-row);
    font-size: 0.875rem;
  }
  .activity-section li > span:first-child {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .meta {
    font-size: var(--text-sm);
    color: var(--meta);
  }
  .meta time {
    font-family: var(--font-mono);
  }
  .hidden-flag,
  .upcoming-flag {
    margin-left: 6px;
  }
  @container (max-width: 759px) {
    .authority-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 599px) {
    .role-row {
      grid-template-columns: minmax(0, 0.7fr) minmax(0, 1fr) auto;
    }
  }
</style>
