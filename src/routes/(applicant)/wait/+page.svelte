<script lang="ts">
  import { signOut } from "@auth/sveltekit/client";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<MemberPage title="가입 승인 대기 문서" meta="회원 등록 · 승인 대기">
  <section class="wait-status" aria-labelledby="wait-status">
    <SectionHeading number="§1" id="wait-status">접수 상태</SectionHeading>
    <p>
      안녕하세요, {data.user?.name}님. 회원 가입 신청이 정상적으로 접수되었으며,
      현재 관리자의 승인 검토가 진행 중입니다.
    </p>
    <p>승인이 완료되면 SNUMPS 웹페이지의 모든 기능을 이용하실 수 있습니다.</p>
    {#if data.application}
      <dl class="p-dl application-summary">
        <dt>이름</dt>
        <dd>{data.application.name}</dd>
        <dt>학과</dt>
        <dd>{data.application.department}</dd>
        {#if data.application.studentId}
          <dt>학번</dt>
          <dd class="p-mono">{data.application.studentId}</dd>
        {/if}
        <dt>전화번호</dt>
        <dd class="p-mono">{data.application.phone}</dd>
        <dt>신청 시각</dt>
        <dd>
          {new Date(data.application.submittedAt).toLocaleString("ko-KR")}
        </dd>
      </dl>
    {/if}
  </section>
  <div class="actions">
    <a href="/signup/edit" class="p-btn p-btn--primary">신청 정보 수정</a>
    <button class="p-btn" onclick={() => signOut()}>로그아웃</button>
  </div>
  {#if data.application}
    <form
      method="POST"
      action="?/withdrawApplication"
      class="withdraw-form"
      onsubmit={(event) => {
        if (!confirm("가입 신청을 철회하고 입력한 개인정보를 삭제할까요?"))
          event.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={data.application.id} />
      <button class="p-btn p-btn--danger">가입 신청 철회</button>
      <p class="p-hint">
        철회하면 대기 중인 신청과 연락처·배경지식이 즉시 삭제됩니다.
      </p>
    </form>
  {/if}
</MemberPage>

<style>
  .wait-status,
  .actions,
  .withdraw-form {
    max-width: 44rem;
  }
  .wait-status p {
    margin: 12px 0 0;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    line-height: 1.75;
    color: var(--ink-2);
  }
  .application-summary {
    margin-top: 20px;
    padding-top: 16px;
    border-top: 1px solid var(--rule);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 28px;
    padding-top: 20px;
    border-top: 2px solid var(--rule-strong);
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
    .actions .p-btn,
    .withdraw-form button {
      flex: 1 1 100%;
      width: 100%;
    }
  }
</style>
