<script lang="ts">
  import { enhance } from "$app/forms";
  import { actionErrorText } from "$lib/domain/api";
  import SignupMetadataFields from "$lib/components/signup/SignupMetadataFields.svelte";
  import SignupContactFields from "$lib/components/signup/SignupContactFields.svelte";
  import SuccessScreen from "$lib/components/SuccessScreen.svelte";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";

  let { data, form } = $props();
  let submitting = $state(false);
  let withdrawing = $state(false);
  function getIssues(value: typeof form): Record<string, string> {
    return value &&
      "issues" in value &&
      value.issues &&
      typeof value.issues === "object"
      ? (value.issues as Record<string, string>)
      : {};
  }
  let issues = $derived(getIssues(form));
</script>

<MemberPage title="가입 신청 수정 원고" meta="회원 등록 · 승인 전 신청 수정">
  {#if form?.error}
    <Notice tone="error" role="alert" class="page-note">
      <p>{actionErrorText(form, "저장하지 못했습니다.")}</p>
    </Notice>
  {/if}

  {#if form?.success}
    <SuccessScreen
      title={form.operation === "applicationWithdrawn"
        ? "가입 신청을 철회했습니다."
        : "신청 정보가 수정되었습니다."}
      description={form.operation === "applicationWithdrawn"
        ? "입력한 개인정보를 대기열에서 삭제했습니다."
        : "신청 정보가 성공적으로 반영되었습니다."}
      buttonLabel="메인으로 이동"
    />
  {:else if !data.application}
    <Notice title="수정할 신청 없음">
      <p>수정할 가입 신청이 없습니다.</p>
    </Notice>
    <p class="new-application">
      <a href="/signup" class="p-btn p-btn--primary">새 신청서 열기</a>
    </p>
  {:else}
    <form
      class="p-form signup-form"
      method="POST"
      use:enhance={() => {
        submitting = true;
        return async ({ update }) => {
          await update();
          submitting = false;
        };
      }}
    >
      <input type="hidden" name="id" value={data.application?.id} />
      <SignupMetadataFields
        name={data.parsedInfo.name}
        department={data.parsedInfo.department}
        email={data.user?.email ?? ""}
      />
      <SignupContactFields
        title="수정할 항목"
        phone={data.application?.phone}
        studentId={data.application?.studentId}
        background={data.application?.background}
        {issues}
      />
      <div class="p-form-actions">
        <button
          type="submit"
          class="p-btn p-btn--primary p-btn--lg"
          disabled={submitting}
        >
          {submitting ? "처리 중..." : "수정하기"}
        </button>
        <a href="/" class="p-btn p-btn--lg">취소</a>
      </div>
    </form>
    <form
      method="POST"
      action="/wait?/withdrawApplication"
      class="withdraw-form"
      use:enhance={({ cancel }) => {
        if (!confirm("가입 신청을 철회하고 입력한 개인정보를 삭제할까요?")) {
          cancel();
          return;
        }
        withdrawing = true;
        return async ({ update }) => {
          await update();
          withdrawing = false;
        };
      }}
    >
      <input type="hidden" name="id" value={data.application?.id} />
      <button class="p-btn p-btn--danger" disabled={withdrawing}
        >{withdrawing ? "처리 중..." : "가입 신청 철회"}</button
      >
      <p class="p-hint">
        철회하면 대기 중인 신청과 입력한 연락처·배경지식이 즉시 삭제됩니다.
      </p>
    </form>
  {/if}
</MemberPage>

<style>
  :global(.page-note) {
    margin-bottom: 24px !important;
  }
  .signup-form,
  .withdraw-form {
    max-width: 48rem;
  }
  .new-application {
    margin: 20px 0 0;
  }
  .withdraw-form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    margin-top: 40px;
    padding-top: 20px;
    border-top: 1px solid var(--rule);
  }
  .withdraw-form p {
    flex: 1 1 18rem;
    margin: 0;
  }
  @media (max-width: 480px) {
    .withdraw-form button {
      width: 100%;
    }
  }
</style>
