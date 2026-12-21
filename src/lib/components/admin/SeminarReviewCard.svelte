<script lang="ts">
  import { enhance } from "$app/forms";
  import { untrack } from "svelte";
  import type { SubmitFunction } from "@sveltejs/kit";
  import type { AdminSeminarRequestItem } from "$lib/domain/admin-seminars";
  import type { SeminarKind } from "$lib/domain/seminars";

  interface Props {
    request: AdminSeminarRequestItem;
    onTransition: (
      operation: "approved" | "rejected",
      requestId: string,
      mailFailed: boolean,
    ) => void;
    onError: (message: string) => void;
  }

  let { request, onTransition, onError }: Props = $props();
  let selectedKind = $state<SeminarKind>(untrack(() => request.kind));
  let processing = $state<"approve" | "reject" | null>(null);

  function actionEnhancer(operation: "approve" | "reject"): SubmitFunction {
    return () => {
      processing = operation;

      return async ({ result, update }) => {
        processing = null;

        if (result.type === "success") {
          // The verdict lands on /admin — reload this page's board data.
          await update({ reset: false });
          const payload = result.data as { mailFailed?: boolean } | undefined;
          onTransition(
            operation === "approve" ? "approved" : "rejected",
            request.id,
            Boolean(payload?.mailFailed),
          );
          return;
        }

        onError(
          operation === "approve"
            ? "세미나 승인을 처리하지 못했습니다."
            : "세미나 신청을 반려하지 못했습니다.",
        );
      };
    };
  }
</script>

<article class="review-card">
  <header class="card-heading">
    <div>
      <p class="p-meta eyebrow">신청 · {request.id}</p>
      <h3 class="p-record__title">{request.title}</h3>
    </div>
    <span class="p-tag" class:p-tag--accent={request.kind === "regular"}
      >{request.kind === "regular" ? "정기" : "비정기"}</span
    >
  </header>

  <dl class="p-dl metadata">
    <div>
      <dt>신청자</dt>
      <dd>{request.requester.name} · {request.requester.department}</dd>
    </div>
    <div>
      <dt>발표자</dt>
      <dd>{request.speakerLine}</dd>
    </div>
    {#if request.contacts.length}
      <div>
        <dt>연사 연락처</dt>
        <dd>
          {#each request.contacts as contact, i (i)}{#if i},
            {/if}{contact.name}
            &lt;{contact.email}&gt;{/each}
        </dd>
      </div>
    {/if}
    <div>
      <dt>예상 시간</dt>
      <dd>{request.duration}</dd>
    </div>
    <div>
      <dt>선호 시점</dt>
      <dd>{request.preferredTiming || "미선택"}</dd>
    </div>
    <div>
      <dt>신청일</dt>
      <dd>{new Date(request.createdAt).toLocaleDateString("ko-KR")}</dd>
    </div>
  </dl>

  <details class="p-details">
    <summary>신청 원고 검토</summary>
    <div class="proposal-copy">
      <p>{request.description}</p>
      <p><strong>선수 지식</strong> {request.prerequisites || "없음"}</p>
      {#if request.attachmentUrl}
        <a href={request.attachmentUrl} target="_blank" rel="noreferrer"
          >외부 자료 열기 ↗</a
        >
      {/if}
      {#if request.posterUrl}
        <div class="poster-preview">
          <strong>직접 업로드 포스터</strong>
          <a href={request.posterUrl} target="_blank" rel="noreferrer">
            <!--
              최적화를 태우지 않는다. 심사 중인 신청의 포스터는 **관리자 전용**이고
              (services/asset-access.ts), Vercel 이미지 최적화는 원본을 **쿠키 없이**
              서버에서 가져간다 — 그 요청은 세션이 없어 404를 받는다. 결과는 심사자가
              무엇을 승인하는지 못 보는 깨진 썸네일이다. 원본을 그대로 쓰면 브라우저가
              쿠키를 실어 보내므로 정상적으로 보인다.
            -->
            <img
              src={request.posterUrl}
              alt="{request.title} 포스터"
              loading="lazy"
              decoding="async"
            />
          </a>
        </div>
      {/if}
    </div>
  </details>

  <div class="kind-correction">
    <span class="p-label">승인 시 구분</span>
    <label class:active={selectedKind === "regular"}>
      <input type="radio" value="regular" bind:group={selectedKind} />
      정기
    </label>
    <label class:active={selectedKind === "irregular"}>
      <input type="radio" value="irregular" bind:group={selectedKind} />
      비정기
    </label>
  </div>

  <p class="mail-policy">
    승인 시 ‘일정 추후 안내’를 보내며, 확정 일정은 최초 공개할 때 다시
    안내합니다.
  </p>

  <div class="card-actions">
    {#if request.canApprove}
      <form
        method="POST"
        action="/admin?/approveSeminar"
        use:enhance={actionEnhancer("approve")}
      >
        <input type="hidden" name="id" value={request.id} />
        <input type="hidden" name="kind" value={selectedKind} />
        <button
          class="p-btn p-btn--primary p-btn--sm"
          disabled={processing !== null}
        >
          {processing === "approve" ? "처리 중…" : "승인 및 개설 공지"}
        </button>
      </form>
    {/if}
    {#if request.canReject}
      <form
        method="POST"
        action="/admin?/rejectSeminar"
        use:enhance={actionEnhancer("reject")}
      >
        <input type="hidden" name="id" value={request.id} />
        <button
          class="p-btn p-btn--danger p-btn--sm"
          disabled={processing !== null}
        >
          {processing === "reject" ? "처리 중…" : "반려"}
        </button>
      </form>
    {/if}
  </div>
</article>

<style>
  .metadata > div {
    display: contents;
  }
  .review-card {
    display: grid;
    gap: 12px;
    min-width: 0;
    padding-block: 16px 18px;
    border-top: 1px solid var(--rule-strong);
  }
  .card-heading {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: 12px;
  }
  .eyebrow {
    margin-bottom: 2px;
    font-size: var(--text-xs);
    overflow-wrap: anywhere;
  }
  .metadata {
    font-size: var(--text-sm);
  }
  .proposal-copy {
    display: grid;
    gap: 8px;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    line-height: 1.7;
    color: var(--ink-2);
  }
  .proposal-copy p {
    margin: 0;
  }
  .proposal-copy strong {
    margin-right: 6px;
    color: var(--ink);
  }
  .proposal-copy a {
    width: fit-content;
  }
  .poster-preview {
    display: grid;
    gap: 6px;
    margin-top: 4px;
  }
  .poster-preview img {
    max-width: 220px;
    border: 1px solid var(--rule);
  }
  .kind-correction {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }
  .kind-correction > span {
    margin: 0 auto 0 0;
  }
  .kind-correction label {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid var(--rule);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    cursor: pointer;
  }
  .kind-correction label.active {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--paper);
  }
  .kind-correction label:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .kind-correction input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
  }
  .mail-policy {
    margin: 0;
    padding-left: 10px;
    border-left: 2px solid var(--accent);
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--ink-3);
  }
  .card-actions {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
  }
  .card-actions form {
    margin: 0;
  }
  @media (max-width: 520px) {
    .card-actions,
    .card-actions form,
    .card-actions button {
      width: 100%;
    }
  }
</style>
