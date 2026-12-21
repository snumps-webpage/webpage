<script lang="ts">
  import ExecutiveProfileEditor from "$lib/components/ExecutiveProfileEditor.svelte";
  import AccountSettingsNav from "$lib/components/account/AccountSettingsNav.svelte";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import type { ExecutiveProfileFormFailure } from "$lib/domain/executive-profile";

  let { data, form } = $props();
  const editor = $derived(data.editor);
  const failure = $derived(
    form?.error === "VALIDATION_FAILED"
      ? (form as unknown as ExecutiveProfileFormFailure)
      : null,
  );
</script>

<svelte:head>
  <title>공개 프로필 · SNUMPS</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<MemberPage title="회원 설정" meta="회원 설정 · 회장단 공개 프로필">
  {#snippet nav()}<AccountSettingsNav current="executive-profile" />{/snippet}
  {#snippet lead()}
    <p>
      <a href="/about/executives">역대 회장단</a> 페이지의 내 카드에 무엇을
      보일지 고릅니다. <strong>회원 정보 사용</strong>은 회원 기록의 값을 그대로
      보여 주며, 회원 정보가 바뀌면 함께 바뀝니다. 학번은 입학년도만 공개됩니다.
      처음에는 모두 비공개입니다.
    </p>
  {/snippet}

  <p class="p-meta terms">
    {#each editor.roles as role, i (`${role.term}-${role.title}`)}{i > 0
        ? " · "
        : ""}{role.term}
      {role.title}{/each}
  </p>

  {#if form?.success}
    <Notice tone="success" role="status" class="result-note"
      ><p>공개 프로필을 저장했습니다.</p></Notice
    >
  {:else if form?.error && !failure}
    <Notice tone="error" role="alert" class="result-note">
      <p>{form.message ?? "저장하지 못했습니다. 다시 시도해 주세요."}</p>
    </Notice>
  {/if}

  {#if editor.withdrawn}
    <Notice role="note" class="result-note">
      <p>
        탈퇴 처리 중입니다. 역대 회장단의 자리에는 탈퇴하면서 남기기로 한 항목이
        표시되며, 변경이 필요하면 관리자에게 요청해 주세요. 탈퇴를 철회하면 이
        화면의 설정이 다시 적용됩니다.
      </p>
    </Notice>
  {:else}
    {#key `${editor.memberId}:${JSON.stringify(editor.settings)}`}
      <ExecutiveProfileEditor
        settings={editor.settings}
        linked={editor.linked}
        {failure}
      />
    {/key}
  {/if}
</MemberPage>

<style>
  .terms {
    margin-bottom: 20px;
  }
  :global(.result-note) {
    margin-bottom: 24px !important;
  }
</style>
