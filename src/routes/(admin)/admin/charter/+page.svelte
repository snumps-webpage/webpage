<script lang="ts">
  import { enhance } from "$app/forms";
  import Notice from "$lib/components/paper/Notice.svelte";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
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
<article class="charter-admin">
  <PageHead title="회칙 개정" meta="관리 · 회칙">
    {#snippet lead()}
      <p>
        개정안은 초안으로 만들어 고친 뒤, 이번 학기 회장이 공포합니다. 공포된
        판은 고칠 수 없습니다. 공개 화면:
        <a href="/about/charter">현행 회칙</a>.
      </p>
    {/snippet}
  </PageHead>

  <div class="p-body p-sections">
    {#if form && "operation" in form && form.operation === "withdrawn"}
      <Notice as="p" tone="success" role="status">초안을 철회했습니다.</Notice>
    {:else if form && "error" in form && form.error && !("issues" in form)}
      <Notice as="p" tone="error" role="alert">
        {adminActionErrorMessage(
          form as { error?: string; message?: string },
          "처리하지 못했습니다.",
        )}
      </Notice>
    {/if}

    <section aria-labelledby="list-title">
      <div class="p-section-head">
        <SectionHeading id="list-title" number="§1">개정안</SectionHeading>
        <span class="p-count">{data.amendments.length}건</span>
      </div>
      {#if data.amendments.length === 0}
        <p class="p-empty">아직 개정안이 없습니다.</p>
      {:else}
        <ul class="amendments">
          {#each data.amendments as a (a.id)}
            <li class="amendment p-record" data-status={a.status}>
              <div class="p-record__head">
                <a href="/admin/charter/amendments/{a.id}" class="title"
                  >{a.title}</a
                >
                <span class="tags">
                  <span
                    class="p-tag status"
                    class:p-tag--accent={a.status === "draft"}
                    class:p-tag--muted={a.status === "withdrawn"}
                    >{AMENDMENT_STATUS_LABEL[a.status]}</span
                  >
                  <span class="p-tag kind">{AMENDMENT_KIND_LABEL[a.kind]}</span>
                </span>
              </div>
              <dl class="p-dl">
                <dt>문서</dt>
                <dd>{a.documents.join(", ") || "—"}</dd>
                {#if a.status === "promulgated"}
                  <dt>공포</dt>
                  <dd class="p-mono">{date(a.promulgatedAt)}</dd>
                  <dt>시행</dt>
                  <dd class="p-mono">{date(a.effectiveAt)}</dd>
                {:else if a.status === "withdrawn"}
                  <dt>철회</dt>
                  <dd class="p-mono">{a.withdrawnAt?.slice(0, 10) ?? "—"}</dd>
                {:else}
                  <dt>작성</dt>
                  <dd class="p-mono">{a.createdAt?.slice(0, 10) ?? "—"}</dd>
                  <dt>의결</dt>
                  <dd class="p-mono">{date(a.resolvedAt)}</dd>
                {/if}
              </dl>
              {#if a.status === "draft"}
                <div class="row-actions p-actions p-actions--start">
                  <a
                    class="p-btn p-btn--sm"
                    href="/admin/charter/amendments/{a.id}">편집</a
                  >
                  {#if confirmingWithdraw === a.id}
                    <form
                      method="POST"
                      action="?/withdraw"
                      use:enhance
                      class="p-confirm"
                    >
                      <input type="hidden" name="id" value={a.id} />
                      <p>철회한 초안은 다시 열 수 없습니다.</p>
                      <div class="p-actions p-actions--start">
                        <button
                          class="p-btn p-btn--sm p-btn--danger"
                          type="submit">철회 확정</button
                        >
                        <button
                          class="p-btn p-btn--sm"
                          type="button"
                          onclick={() => (confirmingWithdraw = null)}
                          >취소</button
                        >
                      </div>
                    </form>
                  {:else}
                    <button
                      class="p-btn p-btn--sm"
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

    <section aria-labelledby="create-title">
      <div class="p-section-head">
        <SectionHeading id="create-title" number="§2">새 개정안</SectionHeading>
      </div>
      {#if issues._form}<p class="p-status p-status--error" role="alert">
          {issues._form}
        </p>{/if}
      <form method="POST" action="?/create" use:enhance class="p-form-grid">
        <label class="p-control p-span-all"
          ><span class="p-label">개정명</span>
          <input
            class="p-input"
            name="title"
            required
            maxlength={L.amendmentTitle}
            value={v("title")}
            placeholder="예: 회장단 임기 개정"
          />{#if issues.title}<small class="p-error">{issues.title}</small
            >{/if}</label
        >
        <label class="p-control"
          ><span class="p-label">종류</span>
          <select class="p-select" name="kind">
            {#each Object.entries(AMENDMENT_KIND_LABEL) as [k, label] (k)}
              <option value={k} selected={(v("kind") || "partial") === k}
                >{label}</option
              >
            {/each}
          </select>{#if issues.kind}<small class="p-error">{issues.kind}</small
            >{/if}</label
        >
        <label class="p-control"
          ><span class="p-label">발의 기구</span>
          <select class="p-select" name="proposedBy">
            <option value="" selected={v("proposedBy") === ""}>모름</option>
            {#each Object.entries(AMENDMENT_PROPOSER_LABEL) as [k, label] (k)}
              <option value={k} selected={v("proposedBy") === k}>{label}</option
              >
            {/each}
          </select></label
        >
        <label class="p-control"
          ><span class="p-label">발의일</span>
          <input
            class="p-input"
            type="date"
            name="proposedAt"
            value={v("proposedAt")}
          />{#if issues.proposedAt}<small class="p-error"
              >{issues.proposedAt}</small
            >{/if}</label
        >
        <label class="p-control"
          ><span class="p-label">의결일</span>
          <input
            class="p-input"
            type="date"
            name="resolvedAt"
            value={v("resolvedAt")}
          />{#if issues.resolvedAt}<small class="p-error"
              >{issues.resolvedAt}</small
            >{/if}</label
        >
        <label class="p-control p-span-all"
          ><span class="p-label">개정 이유</span>
          <textarea
            class="p-textarea"
            name="reason"
            rows="3"
            maxlength={L.amendmentReason}>{v("reason")}</textarea
          >{#if issues.reason}<small class="p-error">{issues.reason}</small
            >{/if}</label
        >
        <fieldset class="docs p-span-all">
          <legend class="p-label">고칠 문서</legend>
          {#each data.documents as d (d.id)}
            <label class="p-check"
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
          <label class="p-check"
            ><input type="checkbox" name="newBylaw" bind:checked={newBylaw} />
            새 세칙 만들기</label
          >
          {#if issues.documentIds}<small class="p-error"
              >{issues.documentIds}</small
            >{/if}
          {#if newBylaw}
            <div class="bylaw p-form-grid">
              <label class="p-control"
                ><span class="p-label">세칙 이름</span>
                <input
                  class="p-input"
                  name="bylawTitle"
                  maxlength={L.documentTitle}
                  value={v("bylawTitle")}
                  placeholder="예: 입회 세칙"
                />{#if issues.bylawTitle}<small class="p-error"
                    >{issues.bylawTitle}</small
                  >{/if}</label
              >
              <label class="p-control"
                ><span class="p-label">근거 조문 (회칙)</span>
                <select class="p-select" name="bylawBasisNodeId">
                  <option value="">없음</option>
                  {#each data.basisArticles as a (a.id)}
                    <option
                      value={a.id}
                      selected={v("bylawBasisNodeId") === a.id}
                      >{a.label}</option
                    >
                  {/each}
                </select>{#if issues.bylawBasisNodeId}<small class="p-error"
                    >{issues.bylawBasisNodeId}</small
                  >{/if}</label
              >
            </div>
          {/if}
        </fieldset>
        <div class="p-span-all p-actions p-actions--start">
          <button class="p-btn p-btn--primary" type="submit">초안 만들기</button
          >
        </div>
      </form>
    </section>
  </div>
</article>

<style>
  .amendments {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .amendment[data-status="withdrawn"] .title {
    color: var(--ink-3);
  }
  .title {
    font-family: var(--font-serif);
    font-size: 1.0625rem;
    font-weight: 600;
    text-decoration: none;
  }
  .tags {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .amendment :global(.p-dl) {
    margin-top: 10px;
  }
  .row-actions {
    margin-top: 12px;
  }
  .row-actions form {
    flex: 1 1 18rem;
  }
  .docs {
    display: grid;
    gap: 2px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .docs legend {
    padding: 0;
  }
  .bylaw {
    margin-top: 10px;
    padding-left: 16px;
    border-left: 2px solid var(--rule);
  }
</style>
