<script lang="ts">
  import { enhance } from "$app/forms";
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import AdminSectionNav from "$lib/components/admin/AdminSectionNav.svelte";
  import { MANUSCRIPT } from "$lib/constants";
  import { CHARTER_LIMITS as L } from "$lib/domain/charter";
  import {
    AMENDMENT_KIND_LABEL,
    AMENDMENT_PROPOSER_LABEL,
    AMENDMENT_STATUS_LABEL,
  } from "$lib/domain/charter-editor";
  import { adminActionErrorMessage } from "$lib/domain/admin-dashboard";

  let { data, form } = $props();

  type Values = Record<string, unknown>;
  const values = $derived(
    (form && "values" in form ? (form.values as Values) : {}) ?? {},
  );
  const issues = $derived(
    (form && "issues" in form ? (form.issues as Record<string, string>) : {}) ??
      {},
  );
  const v = (k: string) => (typeof values[k] === "string" ? values[k] : "");
  const pickedDocs = $derived(
    Array.isArray(values.documentIds) ? (values.documentIds as string[]) : [],
  );
  let newBylaw = $state(false);
  $effect(() => {
    if (values.newBylaw === true) newBylaw = true;
  });
  /** 철회 확인 중인 개정안 */
  let confirmingWithdraw = $state<string | null>(null);

  const date = (d: string | null) => d ?? "—";
</script>

<svelte:head><title>회칙 개정 · SNUMPS 관리자</title></svelte:head>
<article class="paper-document">
  <ManuscriptHeader
    title="회칙 개정"
    subtitle="Charter amendments"
    figure={MANUSCRIPT.FIGURES.ADMIN_CHARTER}
  />
  <AdminSectionNav />
  <p class="help">
    개정안은 초안으로 만들어 고친 뒤, 이번 학기 회장이 공포합니다. 공포된 판은
    고칠 수 없습니다. 공개 화면:
    <a href="/about/charter">현행 회칙</a>.
  </p>

  {#if form && "operation" in form && form.operation === "withdrawn"}
    <p class="notice" role="status">초안을 철회했습니다.</p>
  {:else if form && "error" in form && form.error && !("issues" in form)}
    <p class="notice error" role="alert">
      {adminActionErrorMessage(
        form as { error?: string; message?: string },
        "처리하지 못했습니다.",
      )}
    </p>
  {/if}

  <section aria-labelledby="list-title">
    <h2 id="list-title">개정안</h2>
    {#if data.amendments.length === 0}
      <p class="help">아직 개정안이 없습니다.</p>
    {:else}
      <ul class="amendments">
        {#each data.amendments as a (a.id)}
          <li class="amendment" data-status={a.status}>
            <div class="head">
              <span class="status">{AMENDMENT_STATUS_LABEL[a.status]}</span>
              <a href="/admin/charter/amendments/{a.id}" class="title"
                >{a.title}</a
              >
              <span class="kind">{AMENDMENT_KIND_LABEL[a.kind]}</span>
            </div>
            <dl>
              <dt>문서</dt>
              <dd>{a.documents.join(", ") || "—"}</dd>
              {#if a.status === "promulgated"}
                <dt>공포</dt>
                <dd>{date(a.promulgatedAt)}</dd>
                <dt>시행</dt>
                <dd>{date(a.effectiveAt)}</dd>
              {:else if a.status === "withdrawn"}
                <dt>철회</dt>
                <dd>{a.withdrawnAt?.slice(0, 10) ?? "—"}</dd>
              {:else}
                <dt>작성</dt>
                <dd>{a.createdAt?.slice(0, 10) ?? "—"}</dd>
                <dt>의결</dt>
                <dd>{date(a.resolvedAt)}</dd>
              {/if}
            </dl>
            {#if a.status === "draft"}
              <div class="row-actions">
                <a
                  class="paper-btn small"
                  href="/admin/charter/amendments/{a.id}">편집</a
                >
                {#if confirmingWithdraw === a.id}
                  <form method="POST" action="?/withdraw" use:enhance>
                    <input type="hidden" name="id" value={a.id} />
                    <span class="confirm-text"
                      >철회한 초안은 다시 열 수 없습니다.</span
                    >
                    <button class="paper-btn small danger" type="submit"
                      >철회 확정</button
                    >
                    <button
                      class="paper-btn small"
                      type="button"
                      onclick={() => (confirmingWithdraw = null)}>취소</button
                    >
                  </form>
                {:else}
                  <button
                    class="paper-btn small"
                    type="button"
                    onclick={() => (confirmingWithdraw = a.id)}>철회</button
                  >
                {/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section aria-labelledby="create-title" class="create">
    <h2 id="create-title">새 개정안</h2>
    {#if issues._form}<p class="notice error" role="alert">
        {issues._form}
      </p>{/if}
    <form method="POST" action="?/create" use:enhance class="grid">
      <label class="wide"
        >개정명 <input
          name="title"
          required
          maxlength={L.amendmentTitle}
          value={v("title")}
          placeholder="예: 회장단 임기 개정"
        />{#if issues.title}<small class="issue">{issues.title}</small
          >{/if}</label
      >
      <label
        >종류 <select name="kind">
          {#each Object.entries(AMENDMENT_KIND_LABEL) as [k, label] (k)}
            <option value={k} selected={(v("kind") || "partial") === k}
              >{label}</option
            >
          {/each}
        </select>{#if issues.kind}<small class="issue">{issues.kind}</small
          >{/if}</label
      >
      <label
        >발의 기구 <select name="proposedBy">
          <option value="" selected={v("proposedBy") === ""}>모름</option>
          {#each Object.entries(AMENDMENT_PROPOSER_LABEL) as [k, label] (k)}
            <option value={k} selected={v("proposedBy") === k}>{label}</option>
          {/each}
        </select></label
      >
      <label
        >발의일 <input
          type="date"
          name="proposedAt"
          value={v("proposedAt")}
        />{#if issues.proposedAt}<small class="issue">{issues.proposedAt}</small
          >{/if}</label
      >
      <label
        >의결일 <input
          type="date"
          name="resolvedAt"
          value={v("resolvedAt")}
        />{#if issues.resolvedAt}<small class="issue">{issues.resolvedAt}</small
          >{/if}</label
      >
      <label class="wide"
        >개정 이유 <textarea
          name="reason"
          rows="3"
          maxlength={L.amendmentReason}>{v("reason")}</textarea
        >{#if issues.reason}<small class="issue">{issues.reason}</small
          >{/if}</label
      >
      <fieldset class="wide">
        <legend>고칠 문서</legend>
        {#each data.documents as d (d.id)}
          <label class="check"
            ><input
              type="checkbox"
              name="documentIds"
              value={d.id}
              checked={pickedDocs.includes(d.id) ||
                (!form && d.kind === "charter")}
            />
            {d.title}</label
          >
        {/each}
        <label class="check"
          ><input type="checkbox" name="newBylaw" bind:checked={newBylaw} />
          새 세칙 만들기</label
        >
        {#if issues.documentIds}<small class="issue">{issues.documentIds}</small
          >{/if}
        {#if newBylaw}
          <div class="bylaw">
            <label
              >세칙 이름 <input
                name="bylawTitle"
                maxlength={L.documentTitle}
                value={v("bylawTitle")}
                placeholder="예: 입회 세칙"
              />{#if issues.bylawTitle}<small class="issue"
                  >{issues.bylawTitle}</small
                >{/if}</label
            >
            <label
              >근거 조문 (회칙) <select name="bylawBasisNodeId">
                <option value="">없음</option>
                {#each data.basisArticles as a (a.id)}
                  <option value={a.id} selected={v("bylawBasisNodeId") === a.id}
                    >{a.label}</option
                  >
                {/each}
              </select>{#if issues.bylawBasisNodeId}<small class="issue"
                  >{issues.bylawBasisNodeId}</small
                >{/if}</label
            >
          </div>
        {/if}
      </fieldset>
      <div class="wide">
        <button class="paper-btn primary" type="submit">초안 만들기</button>
      </div>
    </form>
  </section>
</article>

<style>
  .help {
    color: var(--latex-muted);
    font-size: 0.85rem;
  }
  h2 {
    font-size: 1.05rem;
    margin: 1.6rem 0 0.6rem;
  }
  .notice {
    padding: 0.6rem 0.8rem;
    border-left: 4px solid var(--latex-accent);
  }
  .notice.error {
    border-left-color: var(--color-danger-text, #b00);
  }
  .amendments {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.6rem;
  }
  .amendment {
    border: 1px solid var(--latex-rule);
    padding: 0.6rem 0.8rem;
  }
  .amendment[data-status="withdrawn"] {
    opacity: 0.65;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: baseline;
  }
  .status,
  .kind {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    padding: 0.1rem 0.4rem;
    border: 1px solid var(--latex-rule);
  }
  .amendment[data-status="draft"] .status {
    border-color: var(--latex-accent);
    color: var(--latex-accent);
  }
  .title {
    font-weight: 700;
    color: var(--latex-text);
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.15rem 0.7rem;
    margin: 0.5rem 0 0;
    font-size: 0.82rem;
  }
  dt {
    color: var(--latex-muted);
  }
  dd {
    margin: 0;
  }
  .row-actions,
  .row-actions form {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
    margin-top: 0.5rem;
  }
  .confirm-text {
    font-size: 0.8rem;
    color: var(--color-danger-text, #b00);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.7rem;
  }
  .grid label,
  .bylaw label {
    display: grid;
    gap: 0.25rem;
    font-size: 0.82rem;
  }
  .grid .wide {
    grid-column: 1 / -1;
  }
  fieldset {
    border: 1px solid var(--latex-rule);
    display: grid;
    gap: 0.4rem;
  }
  .grid label.check {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .bylaw {
    display: grid;
    gap: 0.5rem;
    padding-left: 1.4rem;
  }
  .issue {
    color: var(--color-danger-text, #b00);
  }
  input,
  select,
  textarea {
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--latex-rule);
    background: var(--latex-bg);
    color: var(--latex-text);
    font-family: var(--font-body);
    max-width: 100%;
  }
  @media (max-width: 620px) {
    .grid {
      grid-template-columns: 1fr;
    }
  }
</style>
