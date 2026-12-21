<script lang="ts" module>
  /** Sections report which record the backend action just changed. */
  export type MemberSectionOperation =
    | "memberUpdated"
    | "statusUpdated"
    | "alumniRevoked"
    | "privateInfoUpdated"
    | "withdrawalHoldUpdated";
</script>

<script lang="ts">
  import { enhance } from "$app/forms";
  import { untrack } from "svelte";
  import { withdrawalGraceEndsAt } from "$lib/domain/account";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import type {
    ActiveMemberStatus,
    AdminMemberDetail,
  } from "$lib/domain/members";

  let {
    member,
    onresult,
  }: {
    member: AdminMemberDetail;
    onresult: (operation: MemberSectionOperation) => void;
  } = $props();

  const initialMember = untrack(() => ({
    name: member.name,
    department: member.department,
    joinedAt: member.joinedAt,
    projectTitle: member.project?.title ?? "",
    projectUrl: member.project?.url ?? "",
    status: member.status,
    privateEmail: member.privateInfo?.email ?? "",
    privatePhone: member.privateInfo?.phone ?? "",
    privateBackground: member.privateInfo?.background ?? "",
  }));
  let name = $state(initialMember.name);
  let department = $state(initialMember.department);
  let joinedAt = $state(initialMember.joinedAt ?? "");
  let projectTitle = $state(initialMember.projectTitle);
  let projectUrl = $state(initialMember.projectUrl);
  let selectedStatus = $state<ActiveMemberStatus>(
    initialMember.status === "regular" ? "regular" : "associate",
  );
  let alumniReason = $state("");
  let privateEmail = $state(initialMember.privateEmail);
  let privatePhone = $state(initialMember.privatePhone);
  let privateBackground = $state(initialMember.privateBackground);
  let processing = $state<string | null>(null);
  let recordIssues = $state<Record<string, string>>({});
  let statusIssues = $state<Record<string, string>>({});
  let privateIssues = $state<Record<string, string>>({});

  type SectionKind = "record" | "status" | "alumni" | "private" | "withdrawal";

  function failureData(result: import("@sveltejs/kit").ActionResult) {
    return result.type === "failure"
      ? (result.data as {
          error?: string;
          message?: string;
          issues?: Record<string, string>;
        })
      : null;
  }

  const OPERATION_BY_KIND: Record<SectionKind, MemberSectionOperation> = {
    record: "memberUpdated",
    status: "statusUpdated",
    alumni: "alumniRevoked",
    private: "privateInfoUpdated",
    withdrawal: "withdrawalHoldUpdated",
  };

  function actionEnhancer(kind: SectionKind) {
    processing = kind;
    if (kind === "record") recordIssues = {};
    if (kind === "status" || kind === "alumni" || kind === "withdrawal") {
      statusIssues = {};
    }
    if (kind === "private") privateIssues = {};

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
        // The action returns no record — re-run the load, the data authority.
        await update({ reset: false });
        onresult(OPERATION_BY_KIND[kind]);
        if (kind === "alumni") alumniReason = "";
        return;
      }
      const failure = failureData(result);
      const issues = failure?.issues ?? {
        _form:
          failure?.message ??
          failure?.error ??
          "변경 사항을 저장하지 못했습니다.",
      };
      if (kind === "record") recordIssues = issues;
      else if (kind === "private") privateIssues = issues;
      else statusIssues = issues;
    };
  }

  function statusLabel(status: AdminMemberDetail["status"]) {
    return {
      associate: "준회원",
      regular: "정회원",
      withdrawn: "탈퇴 처리 중",
    }[status];
  }

  function alumniLabel() {
    if (member.isAlumni) return "동문 지위 보유";
    if (member.alumniRevoked) return "동문 지위 박탈됨";
    return "동문 지위 미취득";
  }

  function graceEndDate(requestedAt: string) {
    return new Date(withdrawalGraceEndsAt(requestedAt)).toLocaleDateString(
      "ko-KR",
      { timeZone: "Asia/Seoul" },
    );
  }
</script>

<div class="record-grid">
  <section class="record-section">
    <header class="section-head">
      <SectionHeading number="§1" size="md">회원 기본정보</SectionHeading>
    </header>
    <!-- Shown for every member: one stored without a join date gets the
         form too, asking for the date (decision #3, audit LC11-3). -->
    <form
      method="POST"
      action="?/updateMember"
      use:enhance={() => actionEnhancer("record")}
    >
      <label class="p-control">
        <span class="p-label">이름</span>
        <input
          class="p-input"
          name="name"
          bind:value={name}
          aria-invalid={!!recordIssues.name}
        />
        {#if recordIssues.name}<span class="p-error field-error"
            >{recordIssues.name}</span
          >{/if}
      </label>
      <label class="p-control">
        <span class="p-label">학과</span>
        <input
          class="p-input"
          name="department"
          bind:value={department}
          aria-invalid={!!recordIssues.department}
        />
        {#if recordIssues.department}<span class="p-error field-error"
            >{recordIssues.department}</span
          >{/if}
      </label>
      <label class="p-control">
        <span class="p-label">가입일</span>
        <input
          class="p-input"
          type="date"
          name="joinedAt"
          bind:value={joinedAt}
          required
          aria-invalid={!!recordIssues.joinedAt}
        />
        {#if recordIssues.joinedAt}<span class="p-error field-error"
            >{recordIssues.joinedAt}</span
          >{:else if !member.joinedAt}<span class="p-hint field-note"
            >가입일 기록이 없습니다. 가입일을 입력해야 기본정보를 저장할 수
            있습니다.</span
          >{/if}
      </label>
      <div class="project-fields">
        <label class="p-control">
          <span class="p-label">개인 프로젝트 제목</span>
          <input
            class="p-input"
            name="projectTitle"
            bind:value={projectTitle}
            aria-invalid={!!recordIssues.projectTitle}
            placeholder="선택 입력"
          />
          {#if recordIssues.projectTitle}<span class="p-error field-error"
              >{recordIssues.projectTitle}</span
            >{/if}
        </label>
        <label class="p-control">
          <span class="p-label">프로젝트 URL</span>
          <input
            class="p-input"
            type="url"
            name="projectUrl"
            bind:value={projectUrl}
            aria-invalid={!!recordIssues.projectUrl}
            placeholder="https://"
          />
          {#if recordIssues.projectUrl}<span class="p-error field-error"
              >{recordIssues.projectUrl}</span
            >{/if}
        </label>
      </div>
      {#if recordIssues._form}<p class="p-error field-error">
          {recordIssues._form}
        </p>{/if}
      <footer>
        <p>공개 회원 명단과 프로젝트 아카이브의 원본 데이터입니다.</p>
        <button class="p-btn p-btn--primary" disabled={processing === "record"}>
          기본정보 저장
        </button>
      </footer>
    </form>
  </section>

  <section class="record-section status-section">
    <header class="section-head">
      <SectionHeading number="§2" size="md">회원 지위와 동문</SectionHeading>
    </header>
    <div class="status-summary">
      <div>
        <span>현재 지위</span><strong>{statusLabel(member.status)}</strong>
      </div>
      <div><span>동문</span><strong>{alumniLabel()}</strong></div>
      <div>
        <span>최근 지위 변경</span>
        <strong
          >{new Date(member.statusChangedAt).toLocaleString("ko-KR")}</strong
        >
      </div>
    </div>

    {#if member.status !== "withdrawn"}
      <form
        class="status-form"
        method="POST"
        action="?/setStatus"
        use:enhance={() => actionEnhancer("status")}
      >
        <label class="p-control">
          <span class="p-label">지위 변경</span>
          <select class="p-select" name="status" bind:value={selectedStatus}>
            <option value="associate">준회원</option>
            <option value="regular">정회원</option>
          </select>
        </label>
        <p>
          정회원 승격 시 동문 지위를 함께 취득합니다. 이후 준회원으로 변경해도
          동문 지위는 유지됩니다.
        </p>
        {#if statusIssues.status}<p class="p-error field-error">
            {statusIssues.status}
          </p>{/if}
        <button
          class="p-btn p-btn--primary"
          disabled={processing === "status" || selectedStatus === member.status}
          onclick={(event) => {
            if (
              member.status === "regular" &&
              selectedStatus === "associate" &&
              !confirm(
                "준회원으로 변경해도 동문 지위는 유지됩니다. 계속하시겠습니까?",
              )
            )
              event.preventDefault();
          }}>지위 저장</button
        >
      </form>
    {:else if member.withdrawal}
      <div class="withdrawal-panel">
        <p>
          {new Date(member.withdrawal.requestedAt).toLocaleString("ko-KR")} 신청 ·
          {member.withdrawal.holdBy
            ? "관리자 보존 필요 표시"
            : `${graceEndDate(member.withdrawal.requestedAt)} 유예 종료 · 이후 처리 정책 보류`}
        </p>
        <form
          method="POST"
          action={member.withdrawal.holdBy
            ? "?/releaseWithdrawalHold"
            : "?/holdWithdrawal"}
          use:enhance={() => actionEnhancer("withdrawal")}
        >
          <button
            class="p-btn"
            class:p-btn--danger={!!member.withdrawal.holdBy}
            disabled={processing === "withdrawal"}
            onclick={(event) => {
              const message = member.withdrawal?.holdBy
                ? "보존 필요 표시를 해제하면 오늘부터 1개월 유예를 다시 계산합니다. 계속하시겠습니까?"
                : "이 탈퇴 정보를 보존 필요 상태로 표시하시겠습니까?";
              if (!confirm(message)) event.preventDefault();
            }}
            >{member.withdrawal.holdBy
              ? "보존 표시 해제"
              : "보존 필요 표시"}</button
          >
        </form>
      </div>
    {/if}

    {#if member.isAlumni}
      <form
        class="alumni-form"
        method="POST"
        action="?/revokeAlumni"
        use:enhance={() => actionEnhancer("alumni")}
      >
        <label class="p-control">
          <span class="p-label">동문 지위 박탈 사유</span>
          <textarea
            class="p-textarea"
            name="reason"
            rows="2"
            bind:value={alumniReason}
            aria-invalid={!!statusIssues.reason}
            placeholder="회원 기록에 남길 구체적인 사유"></textarea>
          {#if statusIssues.reason}<span class="p-error field-error"
              >{statusIssues.reason}</span
            >{/if}
        </label>
        <button
          class="p-btn p-btn--danger"
          disabled={processing === "alumni"}
          onclick={(event) => {
            if (
              !confirm(
                "동문 지위를 박탈하면 향후 정회원 승격으로 복원되지 않습니다.",
              )
            ) {
              event.preventDefault();
            }
          }}>동문 지위 박탈</button
        >
      </form>
    {:else if member.alumniRevoked}
      <p class="revoked-note">
        박탈 이력이 있어 정회원으로 승격해도 동문 지위가 자동 부여되지 않습니다.
      </p>
      <p class="revoked-note">
        박탈 사유: {member.alumniRevocationReason ??
          "회원 기록에 없음 (필드 도입 전 박탈 — 감사 로그 참조)"}
      </p>
    {/if}
    {#if statusIssues._form}<p class="p-error field-error section-error">
        {statusIssues._form}
      </p>{/if}
  </section>

  <section class="record-section private-section">
    <header class="section-head">
      <SectionHeading number="§3" size="md">비공개 회원 정보</SectionHeading>
    </header>
    {#if member.privateInfo}
      <form
        method="POST"
        action="?/updatePrivateInfo"
        use:enhance={() => actionEnhancer("private")}
      >
        <label class="p-control">
          <span class="p-label">로그인 이메일</span>
          <input
            class="p-input"
            type="email"
            name="email"
            bind:value={privateEmail}
            aria-invalid={!!privateIssues.email}
          />
          {#if privateIssues.email}<span class="p-error field-error"
              >{privateIssues.email}</span
            >{/if}
        </label>
        <label class="p-control">
          <span class="p-label">전화번호</span>
          <input
            class="p-input"
            name="phone"
            bind:value={privatePhone}
            aria-invalid={!!privateIssues.phone}
            placeholder="010-1234-5678"
          />
          {#if privateIssues.phone}<span class="p-error field-error"
              >{privateIssues.phone}</span
            >{/if}
        </label>
        <label class="p-control background-field">
          <span class="p-label">배경지식</span>
          <textarea
            class="p-textarea"
            name="background"
            rows="3"
            bind:value={privateBackground}
            aria-invalid={!!privateIssues.background}></textarea>
          {#if privateIssues.background}<span class="p-error field-error"
              >{privateIssues.background}</span
            >{/if}
        </label>
        {#if privateIssues._form}<p class="p-error field-error">
            {privateIssues._form}
          </p>{/if}
        <footer>
          <p>열람과 변경은 감사 기록 대상이며 공개 DTO에 포함되지 않습니다.</p>
          <button
            class="p-btn p-btn--primary"
            disabled={processing === "private"}
          >
            비공개 정보 저장
          </button>
        </footer>
      </form>
    {:else}
      <p class="section-note">개인정보 레코드가 없어 수정할 수 없습니다.</p>
    {/if}
  </section>
</div>

<style>
  .record-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
    gap: 40px 40px;
    margin-bottom: 48px;
    align-items: start;
  }
  .record-section {
    min-width: 0;
  }
  .section-head {
    padding-bottom: 10px;
    border-bottom: 2px solid var(--rule-strong);
  }
  .record-section form p {
    margin: 0;
  }
  .record-section form {
    display: grid;
    gap: 16px;
    padding: 16px 0 0;
  }
  .project-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: 16px;
  }
  .record-section footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding-top: 14px;
    padding-bottom: 1.7rem;
    border-top: 1px solid var(--rule);
  }
  .record-section footer p,
  .status-form > p,
  .section-note,
  .revoked-note {
    flex: 1 1 14rem;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--ink-3);
  }
  .section-note,
  .revoked-note {
    margin: 12px 0 0;
  }
  .field-error,
  .field-note {
    display: block;
  }
  .status-summary {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 16px;
    padding: 14px 0;
    font-family: var(--font-sans);
  }
  .status-summary div:last-child {
    grid-column: 1 / -1;
  }
  .status-summary div {
    display: grid;
    gap: 2px;
  }
  .status-summary span {
    font-size: var(--text-sm);
    color: var(--meta);
  }
  .status-summary strong {
    font-size: 0.9375rem;
    font-weight: 500;
  }
  .status-form,
  .alumni-form,
  .withdrawal-panel {
    border-top: 1px solid var(--rule);
  }
  .status-form,
  .alumni-form {
    padding-bottom: 16px !important;
  }
  .withdrawal-panel {
    display: grid;
    gap: 12px;
    padding: 14px 0;
  }
  .withdrawal-panel p {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--ink-3);
  }
  .withdrawal-panel form {
    padding: 0;
  }
  .section-error {
    margin: 0 0 12px;
  }
  .private-section {
    grid-column: 1 / -1;
  }
  .private-section form {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
  .private-section .background-field,
  .private-section footer,
  .private-section form > .field-error {
    grid-column: 1 / -1;
  }
  @container (max-width: 759px) {
    .record-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .private-section {
      grid-column: auto;
    }
    .private-section form {
      grid-template-columns: minmax(0, 1fr);
    }
    .private-section .background-field,
    .private-section footer,
    .private-section form > .field-error {
      grid-column: auto;
    }
  }
</style>
