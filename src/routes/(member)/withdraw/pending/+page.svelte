<script lang="ts">
  import { enhance } from "$app/forms";
  import { signOut } from "@auth/sveltekit/client";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import { formatKstLongDateTime as dateTime } from "$lib/domain/date-format";

  let { data, form } = $props();
  let cancelling = $state(false);
</script>

<svelte:head>
  <title>탈퇴 처리 중 · SNUMPS</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<MemberPage title="탈퇴 처리 중" meta="회원 상태 · 탈퇴 유예 기간">
  <section class="status-sheet" aria-labelledby="pending-status">
    <p class="p-meta">STATUS · WITHDRAWN</p>
    <SectionHeading id="pending-status"
      >{data.memberName}님의 회원 기능이 중지되었습니다.</SectionHeading
    >
    <p class="status-lead">
      유예 기간 안에는 아래 버튼으로 탈퇴 신청을 철회하고 기존 지위로 돌아갈 수
      있습니다.
    </p>

    <dl class="p-dl">
      <dt>신청 시각</dt>
      <dd>{dateTime(data.state.requestedAt)}</dd>
      <dt>개인정보 처리</dt>
      <dd>
        {data.state.held
          ? "관리자가 보존 필요 상태로 표시함"
          : `${dateTime(data.state.deleteAfter)}에 유예 종료 · 이후 처리 정책은 확정 전`}
      </dd>
    </dl>
  </section>

  {#if form?.error}
    <Notice tone="error" role="alert" class="error-note">
      <p>이미 처리되었거나 철회할 수 없는 신청입니다.</p>
    </Notice>
  {/if}

  <div class="actions">
    <form
      method="POST"
      action="?/cancelWithdrawal"
      use:enhance={() => {
        cancelling = true;
        return async ({ update }) => {
          await update();
          cancelling = false;
        };
      }}
    >
      <button class="p-btn p-btn--primary" disabled={cancelling}>
        {cancelling ? "복원 중…" : "탈퇴 신청 철회"}
      </button>
    </form>
    <button class="p-btn" onclick={() => signOut({ redirectTo: "/" })}
      >로그아웃</button
    >
  </div>
  <p class="p-hint footnote">
    * 철회하면 탈퇴 신청 직전의 준회원 또는 정회원 지위로 복원됩니다.
  </p>
</MemberPage>

<style>
  .status-sheet {
    display: grid;
    gap: 12px;
    max-width: 44rem;
  }
  .status-sheet .p-meta {
    margin: 0;
  }
  .status-lead {
    margin: 0 0 8px;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    line-height: 1.75;
    color: var(--ink-2);
  }
  :global(.error-note) {
    margin-top: 24px !important;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 28px;
    padding-top: 20px;
    border-top: 2px solid var(--rule-strong);
  }
  .footnote {
    margin-top: 14px;
  }
  @media (max-width: 500px) {
    .actions form,
    .actions .p-btn {
      flex: 1 1 100%;
      width: 100%;
    }
  }
</style>
