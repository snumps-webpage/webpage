<script lang="ts">
  import { enhance } from "$app/forms";
  import { toasts } from "$lib/toasts";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import SuccessScreen from "$lib/components/SuccessScreen.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";

  let { data } = $props();
  let processing = $state(false);
  let success = $state(false);
</script>

<svelte:head>
  <title>{data.event.title} 출석 · SNUMPS</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<MemberPage title={data.event.title} meta="출석 체크인">
  <div class="event-sheet">
    {#if success}
      <SuccessScreen
        title="출석 승인 요청을 접수했습니다."
        description="운영진 승인 후 활동 이력에 반영됩니다. 창을 닫으셔도 됩니다."
        buttonLabel="홈으로 이동"
      />
    {:else}
      <section aria-labelledby="event-meta-heading">
        <SectionHeading
          number="§1"
          size="md"
          id="event-meta-heading"
          class="event-heading">활동 정보</SectionHeading
        >
        <p class="meta">
          <Tag>{data.event.type}</Tag>
          <span class="date p-mono"
            >{new Date(data.event.date).toLocaleString()}</span
          >
        </p>
        {#if data.context}
          <dl class="p-dl event-context">
            <dt>{data.context.primaryLabel}</dt>
            <dd>{data.context.primaryValue}</dd>
            <dt>{data.context.secondaryLabel}</dt>
            <dd>{data.context.secondaryValue}</dd>
          </dl>
        {/if}
        <p class="participant">
          참가자: <strong>{data.user?.name}</strong> ({data.user?.email})
        </p>
      </section>
      <form
        method="POST"
        action="?/attend"
        use:enhance={() => {
          processing = true;
          return async ({ result }) => {
            processing = false;
            if (result.type === "success") {
              if (result.data?.error) {
                toasts.error(
                  (result.data.message as string) || "오류가 발생했습니다.",
                );
              } else {
                success = true;
              }
            } else if (result.type === "failure") {
              const payload = result.data as
                { message?: string; error?: string } | undefined;
              toasts.error(
                payload?.message ||
                  (payload?.error === "CONFLICT"
                    ? "이미 출석하셨습니다."
                    : "처리 중 오류가 발생했습니다."),
              );
            } else if (result.type === "error") {
              toasts.error("서버 오류가 발생했습니다.");
            }
          };
        }}
      >
        <div class="p-form-actions">
          <button
            class="p-btn p-btn--primary p-btn--lg p-btn--block"
            disabled={processing}
          >
            {#if processing}
              <span class="spinner" aria-hidden="true"></span> 처리 중...
            {:else}
              출석 승인 요청 (Check In)
            {/if}
          </button>
        </div>
      </form>
    {/if}
  </div>
</MemberPage>

<style>
  .event-sheet {
    max-width: 40rem;
  }

  :global(.event-heading) {
    margin-bottom: 12px !important;
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin: 0 0 16px;
  }

  .date {
    font-size: var(--text-sm);
    color: var(--meta);
  }

  .event-context {
    margin-bottom: 16px;
    padding: 12px 0;
    border-top: 1px solid var(--rule);
    border-bottom: 1px solid var(--rule);
  }

  .participant {
    margin: 0 0 24px;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .spinner {
    display: inline-block;
    width: 0.9rem;
    height: 0.9rem;
    border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
    border-top-color: currentColor;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
