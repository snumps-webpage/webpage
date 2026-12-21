<script lang="ts">
  import { enhance } from "$app/forms";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import StudyRequestForm from "$lib/components/study/StudyRequestForm.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";

  let { data } = $props();
  const requests = $derived(data.myRequests);
  let notice = $state<string | null>(null);
  let withdrawingId = $state<string | null>(null);

  const STATUS_TONES = {
    pending: "warn",
    approved: "accent",
    rejected: "danger",
    withdrawn: "muted",
  } as const;

  function statusLabel(status: (typeof requests)[number]["status"]) {
    return {
      pending: "심사 중",
      approved: "승인",
      rejected: "반려",
      withdrawn: "철회",
    }[status];
  }
</script>

<svelte:head><title>스터디 개설 신청 · SNUMPS</title></svelte:head>

<MemberPage title="스터디 개설 신청" meta="스터디 · 개설 신청">
  {#if notice}
    <Notice tone="success" role="status" class="apply-notice">
      <p>{notice}</p>
      <button
        type="button"
        class="notice-close"
        aria-label="알림 닫기"
        onclick={() => (notice = null)}>×</button
      >
    </Notice>
  {/if}

  <Golden asideLabel="내 신청">
    <section aria-labelledby="proposal-heading">
      <SectionHeading number="§1" id="proposal-heading" class="apply-heading"
        >개설 내용</SectionHeading
      >
      <StudyRequestForm
        defaultSemester={data.defaultSemester}
        onSubmitted={() => (notice = "스터디 개설 신청을 제출했습니다.")}
      />
    </section>

    {#snippet aside()}
      <SectionHeading
        number="§2"
        size="sm"
        id="requests-heading"
        class="apply-heading">내 신청</SectionHeading
      >
      <ul class="request-list">
        {#each requests as request (request.id)}
          <li class="request-card" data-status={request.status}>
            <div class="request-head">
              <strong>{request.title}</strong>
              <Tag tone={STATUS_TONES[request.status]}
                >{statusLabel(request.status)}</Tag
              >
            </div>
            <p class="p-meta">
              {request.semester} · {new Date(
                request.submittedAt,
              ).toLocaleDateString("ko-KR")}
            </p>
            {#if request.status === "pending"}
              <form
                method="POST"
                action="?/withdraw"
                use:enhance={() => {
                  withdrawingId = request.id;
                  return async ({ result, update }) => {
                    withdrawingId = null;
                    if (result.type === "success") {
                      await update();
                      notice = "신청을 철회했습니다.";
                    }
                  };
                }}
              >
                <input type="hidden" name="id" value={request.id} />
                <button
                  class="p-btn p-btn--sm p-btn--danger"
                  disabled={withdrawingId === request.id}
                  onclick={(event) => {
                    if (!confirm("이 스터디 개설 신청을 철회하시겠습니까?")) {
                      event.preventDefault();
                    }
                  }}>신청 철회</button
                >
              </form>
            {/if}
          </li>
        {:else}
          <li class="p-empty">제출한 신청이 없습니다.</li>
        {/each}
      </ul>
    {/snippet}
  </Golden>
</MemberPage>

<style>
  :global(.apply-notice) {
    display: flex !important;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 20px !important;
    padding-block: 4px !important;
  }
  .notice-close {
    flex: none;
    width: var(--touch);
    min-height: var(--touch);
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font-family: var(--font-sans);
    font-size: 1.1rem;
    cursor: pointer;
  }
  :global(.apply-heading) {
    margin-bottom: 16px !important;
  }
  .request-list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--rule);
  }
  .request-card {
    display: grid;
    gap: 6px;
    padding: 12px 0;
    border-bottom: 1px solid var(--rule);
  }
  .request-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  .request-head strong {
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .request-card .p-meta {
    font-size: var(--text-xs);
  }
  .request-card form {
    margin-top: 4px;
  }
</style>
