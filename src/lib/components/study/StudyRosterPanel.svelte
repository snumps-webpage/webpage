<script lang="ts">
  import { enhance } from "$app/forms";
  import type { SubmitFunction } from "@sveltejs/kit";
  import type { StudyMemberSummary } from "$lib/domain/studies";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";

  interface Props {
    pendingParticipants: StudyMemberSummary[];
    participants: StudyMemberSummary[];
    organizerIds: string[];
    canManage: boolean;
    onNotice: (message: string) => void;
    onError: (message: string) => void;
  }

  let {
    pendingParticipants,
    participants,
    organizerIds,
    canManage,
    onNotice,
    onError,
  }: Props = $props();

  let processingMemberId = $state<string | null>(null);

  function submitMember(
    memberId: string,
    successMessage: string,
    fallback: string,
  ): SubmitFunction {
    return () => {
      processingMemberId = memberId;
      return async ({ result, update }) => {
        processingMemberId = null;
        if (result.type === "success") {
          await update();
          onNotice(successMessage);
          return;
        }
        const data =
          "data" in result
            ? (result.data as {
                error?: string;
                message?: string;
                issues?: { memberId?: string };
              })
            : null;
        onError(
          data?.issues?.memberId ?? data?.message ?? data?.error ?? fallback,
        );
      };
    };
  }
</script>

<section class="p-section roster-panel" aria-labelledby="roster-heading">
  <div class="p-section__head">
    <SectionHeading number="§3" id="roster-heading">참여자 관리</SectionHeading>
    <Tag>{participants.length}명</Tag>
  </div>

  <div class="roster-block pending-block">
    <h3 class="block-heading">
      참여 대기 <span class="p-mono">{pendingParticipants.length}</span>
    </h3>
    <ul class="p-items member-list">
      {#each pendingParticipants as member (member.id)}
        <li class="p-item member-row pending-row">
          <div class="p-item__body">
            <p class="p-item__title member-name">{member.name}</p>
            <p class="member-dept">{member.department}</p>
          </div>
          {#if canManage}
            <div class="p-item__actions row-actions">
              <form
                method="POST"
                action="?/acceptParticipant"
                use:enhance={submitMember(
                  member.id,
                  `${member.name} 님의 참여 신청을 수락했습니다.`,
                  "참여 신청을 수락하지 못했습니다.",
                )}
              >
                <input type="hidden" name="memberId" value={member.id} />
                <button
                  class="p-btn p-btn--sm p-btn--primary"
                  disabled={processingMemberId === member.id}
                >
                  수락
                </button>
              </form>
              <form
                method="POST"
                action="?/removeParticipant"
                use:enhance={submitMember(
                  member.id,
                  "참여자 목록을 갱신했습니다.",
                  "참여 신청을 거절하지 못했습니다.",
                )}
              >
                <input type="hidden" name="memberId" value={member.id} />
                <button
                  class="p-btn p-btn--sm"
                  disabled={processingMemberId === member.id}
                >
                  거절
                </button>
              </form>
            </div>
          {/if}
        </li>
      {:else}
        <li class="p-empty">대기 중인 신청이 없습니다.</li>
      {/each}
    </ul>
  </div>

  <div class="roster-block">
    <h3 class="block-heading">
      현재 참여자 <span class="p-mono">{participants.length}</span>
    </h3>
    <ul class="p-items member-list">
      {#each participants as member (member.id)}
        <li class="p-item member-row">
          <div class="p-item__body">
            <p class="p-item__title member-name">{member.name}</p>
            <p class="member-dept">{member.department}</p>
          </div>
          {#if organizerIds.includes(member.id)}
            <span class="role-mark"><Tag tone="accent">Organizer</Tag></span>
          {:else if canManage}
            <form
              method="POST"
              action="?/removeParticipant"
              use:enhance={submitMember(
                member.id,
                "참여자 목록을 갱신했습니다.",
                "참여자를 제외하지 못했습니다.",
              )}
            >
              <input type="hidden" name="memberId" value={member.id} />
              <button
                class="p-btn p-btn--sm p-btn--quiet text-action"
                disabled={processingMemberId === member.id}
                onclick={(event) => {
                  if (
                    !confirm(`${member.name} 님을 참여자에서 제외하시겠습니까?`)
                  ) {
                    event.preventDefault();
                  }
                }}>제외</button
              >
            </form>
          {/if}
        </li>
      {/each}
    </ul>
  </div>
</section>

<style>
  .roster-block + .roster-block {
    margin-top: 28px;
  }
  .block-heading {
    margin: 0 0 8px;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--ink);
  }
  .block-heading span {
    margin-left: 6px;
    font-weight: 400;
    color: var(--meta);
  }
  .member-row {
    padding-block: 12px;
  }
  .member-name {
    font-size: 1rem;
  }
  .member-dept {
    margin: 2px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  .pending-row {
    box-shadow: inset 2px 0 0 var(--warn-rule);
    padding-left: 12px;
  }
  .member-row form {
    margin: 0;
  }
  .text-action {
    color: var(--danger-ink);
  }
  .member-list .p-empty {
    border-bottom: 1px solid var(--rule);
  }
</style>
