<script lang="ts">
  import { signIn } from "@auth/sveltekit/client";
  import PublicPage from "$lib/components/public/PublicPage.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";

  let { data } = $props();
  let signingIn = $state(false);

  async function startGoogleSignIn() {
    if (signingIn) return;
    signingIn = true;
    try {
      await signIn("google", { redirectTo: data.redirectTo });
    } finally {
      signingIn = false;
    }
  }
</script>

<svelte:head>
  <title>로그인 · 서울대학교 수학문제연구회</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<PublicPage title="회원 로그인" meta="서울대학교 계정 확인">
  {#snippet lead()}
    <p>
      회원 신청, 세미나와 스터디 참여 기록은 서울대학교 Google 계정에
      연결됩니다.
    </p>
  {/snippet}

  <Golden asideLabel="로그인 안내">
    <section class="login-sheet" aria-label="Google 계정으로 로그인">
      {#if data.errorMessage}
        <Notice tone="error" role="alert" title="로그인할 수 없습니다."
          ><p>{data.errorMessage}</p></Notice
        >
      {/if}

      <button
        class="p-btn p-btn--primary p-btn--lg google-button"
        onclick={startGoogleSignIn}
        disabled={signingIn}
      >
        <span class="g-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
        </span>
        <span
          >{signingIn
            ? "Google로 이동하는 중…"
            : "서울대학교 Google 계정으로 계속"}</span
        >
      </button>

      <p class="privacy-note">
        인증에 성공해도 가입 승인이 완료되지 않은 계정은 가입 신청 또는 승인
        대기 화면으로 이동합니다.
      </p>
    </section>

    {#snippet aside()}
      <dl class="login-notes">
        <dt>허용 계정</dt>
        <dd class="p-mono">@snu.ac.kr</dd>
        <dt>로그인 후</dt>
        <dd>
          {data.redirectTo === "/" ? "회원 대시보드" : "요청한 페이지로 복귀"}
        </dd>
      </dl>
    {/snippet}
  </Golden>
</PublicPage>

<style>
  .login-sheet {
    max-width: 30rem;
  }
  .login-sheet :global(.p-notice) {
    margin-bottom: 20px;
  }
  .google-button {
    width: 100%;
    gap: 12px;
  }
  .google-button:disabled {
    cursor: wait;
  }
  .g-mark {
    display: inline-flex;
    padding: 4px;
    background: var(--paper);
  }
  .g-mark :global(svg) {
    display: block;
  }
  .privacy-note {
    margin: 16px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .login-notes {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 6px 14px;
    margin: 0;
  }
  .login-notes dt {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.9;
    color: var(--meta);
  }
  .login-notes dd {
    margin: 0;
    color: var(--ink-2);
  }
</style>
