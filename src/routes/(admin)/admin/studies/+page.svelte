<script lang="ts">
  import { enhance } from "$app/forms";
  import { onMount } from "svelte";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import AdminStudyRecordEditor, {
    type StudyRecordFormState,
  } from "$lib/components/admin/AdminStudyRecordEditor.svelte";
  import type { AdminStudyRequestItem } from "$lib/domain/studies";
  import { fetchAdminQueue } from "$lib/client/api";
  import { createAdminQueuePoller } from "$lib/client/admin-queue-poller";

  let { data, form } = $props();
  // Load data is the record authority; successful actions re-run it and this
  // writable derived resyncs (the poller may overwrite it in between).
  let requests: AdminStudyRequestItem[] = $derived([...data.requests]);
  const records = $derived(data.records);
  let processingId = $state<string | null>(null);
  let notice = $state<{ tone: "success" | "error"; message: string } | null>(
    null,
  );
  let pollingError = $state<string | null>(null);

  async function refreshRequests() {
    try {
      const response = await fetchAdminQueue<AdminStudyRequestItem>(
        "/api/admin/study-requests",
      );
      requests = response.items;
      pollingError = null;
    } catch {
      pollingError =
        "스터디 신청 큐를 새로고침하지 못했습니다. 직전 목록을 표시합니다.";
    }
  }

  onMount(() => {
    const poller = createAdminQueuePoller(refreshRequests);
    poller.start();
    return () => poller.stop();
  });

  function requestEnhancer(request: AdminStudyRequestItem, approved: boolean) {
    processingId = request.id;
    notice = null;
    return async ({
      result,
      update,
    }: {
      result: import("@sveltejs/kit").ActionResult;
      update: (options?: {
        reset?: boolean;
        invalidateAll?: boolean;
      }) => Promise<void>;
    }) => {
      processingId = null;
      if (result.type === "success") {
        requests = requests.filter((item) => item.id !== request.id);
        // #16 / LB14-1: the verdict stands even when its notice failed — say
        // so instead of claiming a mail that never went out.
        const mailFailed = Boolean(
          (result.data as { mailFailed?: boolean } | undefined)?.mailFailed,
        );
        notice = mailFailed
          ? {
              tone: "success",
              message: approved
                ? `‘${request.title}’을 모집 중 상태로 개설했지만 알림 메일은 보내지 못했습니다. 신청자에게 직접 알려 주세요.`
                : "스터디 신청을 반려했지만 알림 메일은 보내지 못했습니다. 신청자에게 직접 알려 주세요.",
            }
          : approved
            ? {
                tone: "success",
                message: `‘${request.title}’을 모집 중 상태로 개설하고 신청자에게 승인 메일을 보냈습니다.`,
              }
            : {
                tone: "success",
                message:
                  "스터디 신청을 반려하고 신청자에게 결과 메일을 보냈습니다.",
              };
        // The approval creates the study on /admin — reload this page's records.
        await update({ reset: false });
        void refreshRequests();
        return;
      }
      const failure =
        result.type === "failure"
          ? (result.data as { error?: string; message?: string })
          : null;
      notice = {
        tone: "error",
        message:
          failure?.message ??
          failure?.error ??
          "스터디 신청을 처리하지 못했습니다.",
      };
    };
  }
</script>

<svelte:head><title>스터디 승인 · SNUMPS 관리자</title></svelte:head>

<article class="admin-studies">
  <PageHead title="스터디 승인" meta="관리 · 스터디 · {data.currentTerm}">
    {#snippet lead()}
      <p>
        개설 취지와 자료를 검토합니다. 승인하면 신청자를 주최자로 지정해 모집 중
        스터디를 만듭니다.
      </p>
    {/snippet}
    {#snippet actions()}
      <a href="/admin" class="p-btn">전체 관리자 화면</a>
    {/snippet}
  </PageHead>

  <div class="p-body p-sections">
    <section aria-label="스터디 개설 신청">
      <div class="p-section-head">
        <SectionHeading number="§1">개설 신청</SectionHeading>
        <p class="p-count">대기 {requests.length}건</p>
      </div>
      <p class="p-hint queue-hint">
        승인·반려 결과는 신청자에게 1회 안내됩니다.
      </p>

      {#if notice}
        <div
          class="study-notice"
          class:is-error={notice.tone === "error"}
          role="status"
        >
          <p
            class="p-status"
            class:p-status--success={notice.tone === "success"}
            class:p-status--error={notice.tone === "error"}
          >
            {notice.message}
          </p>
          <button
            class="p-btn p-btn--quiet p-btn--sm"
            aria-label="알림 닫기"
            onclick={() => (notice = null)}>×</button
          >
        </div>
      {/if}

      <div class="request-list">
        {#each requests as request (request.id)}
          <article class="p-record">
            <div class="p-record__head">
              <h3 class="p-record__title">{request.title}</h3>
              <span class="p-count"
                >{new Date(request.createdAt).toLocaleDateString("ko-KR")}</span
              >
            </div>
            <p class="p-meta">
              {request.semester} · {request.requester.name}
            </p>
            <p class="description">{request.description}</p>
            <dl class="p-dl">
              <dt>교재·자료</dt>
              <dd>{request.textbook}</dd>
              <dt>신청자</dt>
              <dd>{request.requester.name} · {request.requester.department}</dd>
            </dl>
            <div class="p-actions">
              <form
                method="POST"
                action="/admin?/rejectStudy"
                use:enhance={() => requestEnhancer(request, false)}
              >
                <input type="hidden" name="id" value={request.id} />
                <button
                  class="p-btn p-btn--danger"
                  disabled={processingId === request.id}
                  onclick={(event) => {
                    if (!confirm("이 스터디 개설 신청을 반려하시겠습니까?"))
                      event.preventDefault();
                  }}>반려</button
                >
              </form>
              <form
                method="POST"
                action="/admin?/approveStudy"
                use:enhance={() => requestEnhancer(request, true)}
              >
                <input type="hidden" name="id" value={request.id} />
                <button
                  class="p-btn p-btn--primary"
                  disabled={processingId === request.id}>승인 및 개설</button
                >
              </form>
            </div>
          </article>
        {:else}
          <p class="p-empty">심사할 스터디 신청이 없습니다.</p>
        {/each}
      </div>
    </section>

    <AdminStudyRecordEditor
      {records}
      members={data.members}
      pickers={data.directoryPickers}
      currentTerm={data.currentTerm}
      form={form as StudyRecordFormState | null}
    />

    <footer class="data-freshness">
      {#if pollingError}
        <p class="p-status p-status--error" role="status">{pollingError}</p>
      {/if}
      <p class="p-meta">
        데이터 기준 {new Date(data.generatedAt).toLocaleString("ko-KR")}
      </p>
    </footer>
  </div>
</article>

<style>
  .queue-hint {
    margin: -8px 0 16px;
  }
  .study-notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;
    padding: 8px 8px 8px 16px;
    border: 1px solid var(--success-rule);
    border-left: 2px solid var(--success-ink);
  }
  .study-notice.is-error {
    border-color: var(--danger-rule);
    border-left-color: var(--danger-ink);
  }
  .p-record .p-meta {
    margin-top: 2px;
  }
  .description {
    margin: 10px 0 12px;
    max-width: 48em;
    font-size: 0.9375rem;
    line-height: 1.8;
    color: var(--ink-2);
  }
  .p-record .p-actions {
    margin-top: 14px;
  }
  .p-record form {
    margin: 0;
  }
  .data-freshness {
    display: grid;
    gap: 6px;
    padding-block: 1.7rem;
    border-top: 1px solid var(--rule-control);
    text-align: right;
  }
  @media (max-width: 460px) {
    .p-record .p-actions {
      flex-direction: column-reverse;
      align-items: stretch;
    }
    .p-record .p-actions .p-btn {
      width: 100%;
    }
  }
</style>
