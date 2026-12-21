<script lang="ts">
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import ExecutiveProfileEditor from "$lib/components/ExecutiveProfileEditor.svelte";
  import type { ExecutiveProfileFormFailure } from "$lib/domain/executive-profile";

  let { data, form } = $props();
  const editor = $derived(data.editor);
  const failure = $derived(
    form?.error === "VALIDATION_FAILED"
      ? (form as unknown as ExecutiveProfileFormFailure)
      : null,
  );
  const roleText = (roles: { term: string; title: string }[]) =>
    roles.map((r) => `${r.term} ${r.title}`).join(" · ");
</script>

<svelte:head><title>회장단 공개 프로필 · SNUMPS Admin</title></svelte:head>

<article class="profiles-admin">
  <PageHead title="회장단 공개 프로필" meta="관리 · 임원진 · 공개 프로필">
    {#snippet lead()}
      <p>
        역대 회장·부회장이 <a href="/about/executives">역대 회장단</a> 페이지에
        보일 학과·학번·이메일·근황을 대신 입력합니다. 로그인하지 않는 옛
        회장단도 여기서만 채울 수 있습니다. 본인은 회원 설정의
        <strong>공개 프로필</strong>에서 직접 고칠 수 있으며, 저장은 감사 로그에
        남습니다(값은 남기지 않음).
      </p>
    {/snippet}
    {#snippet actions()}
      <a class="p-btn" href="/admin/executives">← 임원진 배정</a>
    {/snippet}
  </PageHead>

  <div class="p-body layout">
    <nav class="candidates" aria-label="역대 회장·부회장">
      {#each data.candidates as c (c.id)}
        <a
          href={`?member=${encodeURIComponent(c.id)}`}
          aria-current={editor?.memberId === c.id ? "page" : undefined}
        >
          <span class="name">
            {c.name}
            {#if c.legacyOnly}<small class="p-tag p-tag--muted">이주 기록</small
              >{/if}
            {#if c.withdrawn}<small class="p-tag p-tag--muted">탈퇴</small>{/if}
          </span>
          <span class="roles">{roleText(c.roles)}</span>
          <span class="state" class:set={c.hasProfile}>
            {c.hasProfile ? "설정됨" : "미설정"}
          </span>
        </a>
      {:else}
        <p class="p-empty">회장·부회장 기록이 없습니다.</p>
      {/each}
    </nav>

    <section class="editor-pane">
      {#if editor}
        <h2>{editor.name}</h2>
        <p class="roles">{roleText(editor.roles)}</p>
        {#if form?.success}
          <p class="p-status p-status--success result" role="status">
            저장했습니다.
          </p>
        {:else if form?.error && !failure}
          <p class="p-status p-status--error result" role="alert">
            {form.message ?? "저장하지 못했습니다."}
          </p>
        {/if}
        {#if editor.withdrawn}
          <p class="withdrawn-note">
            <strong>탈퇴한 회원입니다.</strong> 역대 회장단의 자리에는 탈퇴하면서
            남기기로 한 값이 적혀 있습니다(탈퇴 시점 스냅숏). 여기서 고치면 그 자리에
            바로 반영됩니다.
          </p>
          {#key `${editor.memberId}:${JSON.stringify(editor.afterWithdrawal)}`}
            <ExecutiveProfileEditor
              mode="withdrawn"
              settings={editor.afterWithdrawal}
              memberId={editor.memberId}
              {failure}
            />
          {/key}
        {:else}
          {#key `${editor.memberId}:${JSON.stringify(editor.settings)}`}
            <ExecutiveProfileEditor
              settings={editor.settings}
              linked={editor.linked}
              memberId={editor.memberId}
              {failure}
            />
          {/key}
        {/if}
      {:else if data.selected}
        <p class="p-empty">
          목록에 없는 회원입니다 — 회장·부회장 이력이 있는 사람만 공개 프로필을
          둘 수 있습니다.
        </p>
      {:else}
        <p class="p-empty">왼쪽 목록에서 편집할 사람을 고르세요.</p>
      {/if}
    </section>
  </div>
</article>

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 18rem) minmax(0, 1fr);
    gap: 32px;
    align-items: start;
  }
  .candidates {
    display: grid;
    max-height: 70vh;
    overflow-y: auto;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
    font-family: var(--font-sans);
  }
  .candidates a {
    display: grid;
    gap: 2px;
    padding: 10px 10px 10px 12px;
    border-left: 2px solid transparent;
    color: var(--ink);
    text-decoration: none;
  }
  .candidates a + a {
    border-top: 1px solid var(--rule-row);
  }
  .candidates a:hover {
    color: var(--accent);
  }
  .candidates a[aria-current="page"] {
    border-left-color: var(--accent);
    background: var(--accent-wash);
  }
  .name {
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    font-weight: 600;
  }
  .name .p-tag {
    margin-left: 4px;
    vertical-align: 0.1em;
  }
  .roles {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.5;
    color: var(--meta);
  }
  .state {
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .state.set {
    color: var(--accent);
    font-weight: 600;
  }
  .editor-pane {
    min-width: 0;
  }
  .editor-pane h2 {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 1.375rem;
    font-weight: 600;
  }
  .editor-pane > .roles {
    margin: 2px 0 16px;
  }
  .result {
    margin-bottom: 12px;
  }
  .withdrawn-note {
    margin: 0 0 16px;
    padding: 12px 16px;
    border: 1px solid var(--warn-rule);
    border-left: 2px solid var(--warn-ink);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    line-height: 1.7;
    color: var(--warn-ink);
  }
  @media (max-width: 760px) {
    .layout {
      grid-template-columns: 1fr;
      gap: 24px;
    }
    .candidates {
      max-height: 40vh;
    }
  }
</style>
