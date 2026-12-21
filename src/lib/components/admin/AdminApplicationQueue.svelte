<script lang="ts">
  import { enhance } from "$app/forms";
  import type { SubmitFunction } from "@sveltejs/kit";
  import type { AdminMembershipApplicationItem } from "$lib/domain/admin-dashboard";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  interface Props {
    applications: AdminMembershipApplicationItem[];
    /** `mailFailed`: the verdict stands but its notice did not go out (#16). */
    onResolved: (
      applicationId: string,
      approved: boolean,
      mailFailed: boolean,
    ) => void;
    onError: (message: string) => void;
  }

  let { applications, onResolved, onError }: Props = $props();
  let processingId = $state<string | null>(null);

  function submit(applicationId: string, approved: boolean): SubmitFunction {
    return () => {
      processingId = applicationId;
      return async ({ result }) => {
        processingId = null;
        if (result.type === "success") {
          const payload = result.data as { mailFailed?: boolean } | undefined;
          onResolved(applicationId, approved, Boolean(payload?.mailFailed));
        } else onError("가입 신청을 처리하지 못했습니다.");
      };
    };
  }
</script>

<section class="admin-section" aria-labelledby="applications-heading">
  <div class="p-section-head">
    <SectionHeading id="applications-heading" number="§1"
      >가입 신청</SectionHeading
    >
    <span class="p-count">{applications.length}건</span>
  </div>

  {#if applications.length === 0}
    <p class="p-empty">처리할 가입 신청이 없습니다.</p>
  {:else}
    <div class="application-grid">
      {#each applications as application (application.id)}
        <article class="application-card">
          <header class="p-record__head">
            <h3 class="p-record__title">
              {application.name}
              <span class="dept">{application.department}</span>
            </h3>
            <time class="p-count" datetime={application.submittedAt}
              >{new Date(application.submittedAt).toLocaleDateString(
                "ko-KR",
              )}</time
            >
          </header>
          <dl class="p-dl">
            <dt>이메일</dt>
            <dd class="p-mono">{application.email}</dd>
            {#if application.studentId}
              <dt>학번</dt>
              <dd class="p-mono">{application.studentId}</dd>
            {/if}
            <dt>전화번호</dt>
            <dd class="p-mono">{application.phone}</dd>
          </dl>
          <details class="p-details">
            <summary>지원 배경 읽기</summary>
            <p class="background">{application.background}</p>
          </details>
          <div class="card-actions">
            <form
              method="POST"
              action="?/approve"
              use:enhance={submit(application.id, true)}
            >
              <input type="hidden" name="id" value={application.id} />
              <button
                class="p-btn p-btn--primary p-btn--block"
                disabled={processingId !== null}>승인</button
              >
            </form>
            <form
              method="POST"
              action="?/reject"
              use:enhance={submit(application.id, false)}
            >
              <input type="hidden" name="id" value={application.id} />
              <button
                class="p-btn p-btn--danger p-btn--block"
                disabled={processingId !== null}>반려</button
              >
            </form>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</section>

<style>
  .application-grid {
    container-type: inline-size;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
    gap: 0 32px;
    border-top: 2px solid var(--rule-strong);
  }
  .application-card {
    display: grid;
    gap: 12px;
    align-content: start;
    padding: 16px 0 20px;
    border-bottom: 1px solid var(--rule);
  }
  .dept {
    margin-left: 6px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--ink-3);
  }
  .background {
    margin: 0;
    font-size: 0.9375rem;
    line-height: var(--leading-read);
    color: var(--ink-2);
  }
  .card-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
</style>
