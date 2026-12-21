<script lang="ts">
  import { enhance } from "$app/forms";
  import type { StudyMemberSummary } from "$lib/domain/studies";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  interface Props {
    pendingTransfer: {
      toMemberId: string;
      toName: string;
      toDepartment: string;
      requestedAt: string;
    } | null;
    candidates: StudyMemberSummary[];
    canTransfer: boolean;
    onNotice: (message: string) => void;
    onError: (message: string) => void;
  }

  let { pendingTransfer, candidates, canTransfer, onNotice, onError }: Props =
    $props();
  let memberId = $state("");
  let processing = $state(false);

  function enhanceTransfer(kind: "propose" | "cancel") {
    processing = true;
    const proposedName = candidates.find((c) => c.id === memberId)?.name;
    return async ({
      result,
      update,
    }: {
      result: import("@sveltejs/kit").ActionResult;
      update: () => Promise<void>;
    }) => {
      processing = false;
      if (result.type === "success") {
        await update();
        onNotice(
          kind === "propose"
            ? `${proposedName ?? "선택한 참여자"} 님에게 주최자 전달을 제안했습니다.`
            : "주최자 전달 제안을 철회했습니다.",
        );
        return;
      }
      const data =
        result.type === "failure"
          ? (result.data as {
              error?: string;
              message?: string;
              issues?: { toMemberId?: string };
            })
          : null;
      onError(
        data?.issues?.toMemberId ??
          data?.message ??
          data?.error ??
          "주최자 전달 제안을 처리하지 못했습니다.",
      );
    };
  }
</script>

<section class="p-section transfer-panel" aria-labelledby="transfer-heading">
  <div class="p-section__head">
    <SectionHeading number="§4" id="transfer-heading"
      >주최자 전달</SectionHeading
    >
    <span class="p-meta">상대방 수락 후 변경</span>
  </div>

  {#if pendingTransfer}
    <div class="p-item pending-transfer">
      <div class="p-item__body">
        <p class="p-item__meta">
          <time datetime={pendingTransfer.requestedAt}
            >{new Date(pendingTransfer.requestedAt).toLocaleString(
              "ko-KR",
            )}</time
          >
        </p>
        <p class="p-item__title">{pendingTransfer.toName}</p>
        <p class="note">{pendingTransfer.toDepartment} · 수락 대기 중</p>
      </div>
      <form
        method="POST"
        action="?/cancelTransfer"
        use:enhance={() => enhanceTransfer("cancel")}
      >
        <button class="p-btn p-btn--sm" disabled={processing}>제안 철회</button>
      </form>
    </div>
  {:else if canTransfer}
    <form
      class="proposal-form"
      method="POST"
      action="?/proposeTransfer"
      use:enhance={() => enhanceTransfer("propose")}
    >
      <label class="p-label" for="transfer-member">새 주최자</label>
      <div class="proposal-row">
        <select
          class="p-select"
          id="transfer-member"
          name="toMemberId"
          bind:value={memberId}
          aria-describedby="transfer-hint"
          required
        >
          <option value="" disabled>현재 참여자 선택</option>
          {#each candidates as candidate (candidate.id)}
            <option value={candidate.id}
              >{candidate.name} · {candidate.department}</option
            >
          {/each}
        </select>
        <button class="p-btn p-btn--primary" disabled={processing || !memberId}
          >전달 제안</button
        >
      </div>
      <p class="p-hint" id="transfer-hint">
        현재 참여자에게만 제안할 수 있습니다. 수락 전까지 주최자 권한은 그대로
        유지됩니다.
      </p>
    </form>
  {:else}
    <p class="p-empty">
      종료되거나 취소된 스터디에서는 주최자를 변경할 수 없습니다.
    </p>
  {/if}
</section>

<style>
  .pending-transfer {
    border-top: 1px solid var(--rule);
  }
  .pending-transfer form {
    margin: 0;
  }
  .note {
    margin: 2px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  .proposal-form {
    max-width: 36rem;
  }
  .proposal-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 10px;
  }
  @media (max-width: 560px) {
    .proposal-row {
      grid-template-columns: 1fr;
    }
  }
</style>
