<script lang="ts">
  import { enhance } from "$app/forms";
  import { actionErrorText } from "$lib/domain/api";
  import SignupMetadataFields from "$lib/components/signup/SignupMetadataFields.svelte";
  import SignupContactFields from "$lib/components/signup/SignupContactFields.svelte";
  import SignupConsentField from "$lib/components/signup/SignupConsentField.svelte";
  import SuccessScreen from "$lib/components/SuccessScreen.svelte";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";

  let { data, form } = $props();
  let submitting = $state(false);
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

<MemberPage
  title="회원가입 신청"
  meta="회원 등록 · 관리자 승인 후 회원 기능 사용"
>
  {#if data.preview}
    <Notice class="page-note">
      <p>개발 프리뷰입니다. 제출한 신청은 관리자 프리뷰 대기열에 반영됩니다.</p>
    </Notice>
  {/if}

  <!-- 순서 중요: 제출 직후엔 pending도 true가 되므로 완료 안내가 먼저 와야 한다 -->
  {#if form?.success}
    <SuccessScreen
      title="가입 신청이 완료되었습니다!"
      description="승인 여부는 메일로 안내됩니다."
      buttonLabel="승인 대기 화면"
      buttonLink={data.preview ? "/wait?preview=1" : "/wait"}
    />
  {:else if data.pending}
    <Notice title="이미 접수된 신청이 있습니다">
      <p>가입 신청이 이미 접수되었습니다. 관리자 승인 결과를 기다려 주세요.</p>
    </Notice>
    <div class="p-form-actions pending-actions">
      <a
        href={data.preview ? "/wait?preview=1" : "/wait"}
        class="p-btn p-btn--primary"
      >
        대기 페이지로 이동
      </a>
      <a href="/signup/edit" class="p-btn">신청 내용 수정</a>
    </div>
  {:else}
    {#if form?.error}
      <Notice tone="error" role="alert" class="page-note">
        <p>{actionErrorText(form, "제출하지 못했습니다.")}</p>
      </Notice>
    {/if}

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
      <SignupMetadataFields
        name={data.parsedInfo.name}
        department={data.parsedInfo.department}
        email={data.user?.email ?? ""}
      />

      <SignupContactFields title="연락처와 배경지식" {issues} />

      <SignupConsentField error={issues.agreement ?? ""} />

      <div class="p-form-actions">
        <button
          type="submit"
          class="p-btn p-btn--primary p-btn--lg"
          disabled={submitting}
        >
          {submitting ? "처리 중..." : "가입 신청하기"}
        </button>
        <a href="/" class="p-btn p-btn--lg">취소</a>
      </div>
    </form>
  {/if}
</MemberPage>

<style>
  :global(.page-note) {
    margin-bottom: 24px !important;
  }
  .signup-form {
    max-width: 48rem;
  }
  .pending-actions {
    margin-top: 24px;
    justify-content: flex-start;
  }
</style>
