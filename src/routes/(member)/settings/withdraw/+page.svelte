<script lang="ts">
  import { enhance } from "$app/forms";
  import AccountSettingsNav from "$lib/components/account/AccountSettingsNav.svelte";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Field from "$lib/components/paper/Field.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import type { WithdrawalFormFailure } from "$lib/domain/account";
  import { actionErrorText } from "$lib/domain/api";
  import {
    cohortLabel,
    WITHDRAWN_FIELD_LABELS,
  } from "$lib/domain/executive-profile";

  let { data, form } = $props();
  let step = $state(1);
  let ackInfo = $state(false);
  let ackDataPolicy = $state(false);
  let confirmName = $state("");

  type WithdrawalActionData = {
    error?: string;
    message?: string;
    issues?: WithdrawalFormFailure["issues"];
    values?: WithdrawalFormFailure["values"];
  };
  const actionForm = $derived(form as WithdrawalActionData | null);

  $effect(() => {
    if (!actionForm?.values) return;
    ackInfo = actionForm.values.ackInfo;
    ackDataPolicy = actionForm.values.ackDataPolicy;
    confirmName = actionForm.values.confirmName;
    if (actionForm.issues?.ackInfo) step = 1;
    else if (actionForm.issues?.ackDataPolicy) step = 2;
    else if (actionForm.issues?.confirmName) step = 3;
  });

  const hasOrganizerConflict = $derived(data.organizedStudies.length > 0);
</script>

<svelte:head>
  <title>회원 탈퇴 · SNUMPS</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<MemberPage title="회원 탈퇴" meta="회원 설정 · 탈퇴 신청 · 3단계 확인">
  {#snippet nav()}<AccountSettingsNav current="withdraw" />{/snippet}

  <ol class="step-index" aria-label="탈퇴 확인 단계">
    <li
      class:current={step === 1}
      class:done={step > 1}
      aria-current={step === 1 ? "step" : undefined}
    >
      1. 접근 제한
    </li>
    <li
      class:current={step === 2}
      class:done={step > 2}
      aria-current={step === 2 ? "step" : undefined}
    >
      2. 데이터 처리
    </li>
    <li
      class:current={step === 3}
      aria-current={step === 3 ? "step" : undefined}
    >
      3. 본인 확인
    </li>
  </ol>

  <!-- CONFLICT (services/withdrawal.ts): still organizes an unfinished study or last admin. -->
  {#if actionForm?.error === "CONFLICT" && actionForm.message}
    <Notice as="aside" tone="error" role="alert" class="conflict-note">
      <p>{actionForm.message}</p>
    </Notice>
  {:else if actionForm?.error === "CONFLICT" || hasOrganizerConflict}
    <Notice
      as="aside"
      tone="warn"
      role="note"
      class="conflict-note"
      title="먼저 주최자를 전달해야 합니다."
    >
      <p>진행 중인 스터디의 주최자는 바로 탈퇴할 수 없습니다.</p>
      <ul>
        <!-- 제목 문자열 목록 — 같은 제목의 스터디가 있으면 값 키가 중복돼 클라이언트가 죽는다 -->
        {#each data.organizedStudies as study, i (i)}
          <li>{study}</li>
        {/each}
      </ul>
      <a class="p-btn p-btn--sm" href="/study">스터디 관리로 이동</a>
    </Notice>
  {:else if actionForm?.error && actionForm.error !== "VALIDATION_FAILED"}
    <Notice as="aside" tone="error" role="alert" class="conflict-note">
      <p>{actionErrorText(actionForm, "탈퇴 요청을 처리하지 못했습니다.")}</p>
    </Notice>
  {:else if actionForm?.issues?._form}
    <Notice as="aside" tone="error" role="alert" class="conflict-note">
      <p>{actionForm.issues._form}</p>
    </Notice>
  {/if}

  <form
    method="POST"
    action="?/requestWithdrawal"
    class="withdraw-form"
    use:enhance
  >
    <section class:hidden={step !== 1} aria-labelledby="withdraw-step-1">
      <SectionHeading number="§1" id="withdraw-step-1"
        >신청 즉시 회원 기능을 사용할 수 없습니다.</SectionHeading
      >
      <p>
        대시보드, 세미나, 스터디와 출석 관리 접근이 즉시 중단되고 탈퇴 처리 중
        화면으로 이동합니다.
      </p>
      <label class="p-choice check-row">
        <input type="checkbox" name="ackInfo" bind:checked={ackInfo} />
        <span>회원 기능 접근이 즉시 제한됨을 확인했습니다.</span>
      </label>
      {#if actionForm?.issues?.ackInfo}<p class="p-error field-error">
          {actionForm.issues.ackInfo}
        </p>{/if}
      <div class="actions end">
        <button
          type="button"
          class="p-btn p-btn--primary"
          disabled={!ackInfo}
          onclick={() => (step = 2)}>다음</button
        >
      </div>
    </section>

    <section class:hidden={step !== 2} aria-labelledby="withdraw-step-2">
      <SectionHeading number="§2" id="withdraw-step-2"
        >개인정보 처리는 1개월간 유예됩니다.</SectionHeading
      >
      <p>
        유예 기간에는 신청을 철회할 수 있습니다. 유예 후 회원 정보와 과거 활동
        이력의 처리 범위는 임원진 정책 확정 뒤 적용하며, 확정 전에는 자동
        익명화를 실행하지 않습니다.
      </p>
      <label class="p-choice check-row">
        <input
          type="checkbox"
          name="ackDataPolicy"
          bind:checked={ackDataPolicy}
        />
        <span>1개월 유예와 유예 후 처리 정책의 보류 상태를 확인했습니다.</span>
      </label>
      {#if actionForm?.issues?.ackDataPolicy}<p class="p-error field-error">
          {actionForm.issues.ackDataPolicy}
        </p>{/if}
      {#if data.executiveChoices}
        <fieldset class="p-fieldset seat-choices">
          <legend class="p-label">역대 회장단 기록</legend>
          <p>
            회장단 이력은 탈퇴 후에도 <a href="/about/executives">역대 회장단</a
            >에 자리로 남습니다. 그 자리에 남길 항목을 고르세요 — 지금 값 그대로
            적히며, 이름을 빼면 직위와 "탈퇴 회원"만 남습니다. 탈퇴 뒤의 변경은
            관리자에게 요청해 주세요.
          </p>
          {#each data.executiveChoices as choice (choice.field)}
            <label class="p-choice check-row">
              <input
                type="checkbox"
                name={`keep.${choice.field}`}
                checked={choice.checked}
              />
              <span>
                <strong>{WITHDRAWN_FIELD_LABELS[choice.field]}</strong>
                <span class="seat-value"
                  >{choice.field === "cohort"
                    ? cohortLabel(choice.value)
                    : choice.value}</span
                >
              </span>
            </label>
          {/each}
        </fieldset>
      {/if}
      <div class="actions">
        <button type="button" class="p-btn" onclick={() => (step = 1)}
          >이전</button
        ><button
          type="button"
          class="p-btn p-btn--primary"
          disabled={!ackDataPolicy}
          onclick={() => (step = 3)}>다음</button
        >
      </div>
    </section>

    <section class:hidden={step !== 3} aria-labelledby="withdraw-step-3">
      <SectionHeading number="§3" id="withdraw-step-3"
        >등록된 이름을 정확히 입력해 주세요.</SectionHeading
      >
      <p>
        이 작업은 <strong>{data.memberName}</strong> 회원의 탈퇴 신청으로 기록됩니다.
      </p>
      <Field
        label="본인 이름"
        id="confirmName"
        class="name-field"
        error={actionForm?.issues?.confirmName}
      >
        {#snippet control(a)}
          <input
            class="p-input"
            id={a.id}
            name="confirmName"
            autocomplete="off"
            bind:value={confirmName}
            aria-invalid={a.invalid ? "true" : undefined}
            aria-describedby={a.describedBy}
          />
        {/snippet}
      </Field>
      <div class="actions">
        <button type="button" class="p-btn" onclick={() => (step = 2)}
          >이전</button
        ><button
          class="p-btn p-btn--danger"
          disabled={confirmName !== data.memberName || hasOrganizerConflict}
          >탈퇴 신청 확정</button
        >
      </div>
    </section>
  </form>
</MemberPage>

<style>
  .step-index {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 24px;
    margin: 0 0 24px;
    padding: 0;
    list-style: none;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--meta);
  }
  .step-index li {
    padding-bottom: 4px;
  }
  .step-index li.current {
    color: var(--ink);
    font-weight: 500;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .step-index li.done {
    text-decoration: line-through;
  }
  :global(.conflict-note) {
    margin-bottom: 24px !important;
  }
  .withdraw-form {
    max-width: 44rem;
  }
  .withdraw-form section {
    display: grid;
    gap: 14px;
  }
  .withdraw-form section.hidden {
    display: none;
  }
  section > p:not(.field-error) {
    margin: 0;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    line-height: 1.75;
    color: var(--ink-2);
  }
  .seat-choices {
    display: grid;
    gap: 8px;
    margin-top: 8px;
    padding: 16px 0 0;
    border-top: 1px solid var(--rule);
  }
  .seat-choices p {
    margin: 0 0 4px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .seat-value {
    margin-left: 6px;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--meta);
    overflow-wrap: anywhere;
  }
  .field-error {
    margin: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
    padding-top: 18px;
    border-top: 2px solid var(--rule-strong);
  }
  .actions.end {
    justify-content: flex-end;
  }
  @media (max-width: 500px) {
    .actions .p-btn {
      flex: 1;
    }
  }
</style>
