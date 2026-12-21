<script lang="ts">
  import { MEMBER_STANDING_LABELS } from "$lib/domain/member-activity";
  import type { DashboardStanding } from "$lib/domain/dashboard";

  /**
   * Margin block: the charter standing from the member activity index
   * (server/public/member-activity.ts — the same count as /members and the
   * admin screens). An associate member (registered this term, below the
   * threshold) sees the progress toward 정회원; everyone else their standing.
   */
  let { standing }: { standing: DashboardStanding } = $props();

  const done = $derived(Math.min(standing.records, standing.threshold));
</script>

{#if standing.standing === "associate"}
  <section class="standing" aria-labelledby="standing-heading">
    <p class="p-kicker" id="standing-heading">정회원까지</p>
    <p class="count">
      {done} <span class="of">/ {standing.threshold} 활동</span>
    </p>
    <div
      class="bar"
      role="img"
      aria-label={`활동 ${standing.threshold}회 중 ${done}회`}
    >
      {#each { length: standing.threshold }, i (i)}
        <span class="step" class:filled={i < done}></span>
      {/each}
    </div>
    <p class="note">
      요건을 채운 다음 날 자동으로 정회원이 됩니다. (회칙 제5조 ④)
    </p>
  </section>
{:else}
  <section class="standing" aria-labelledby="standing-heading">
    <p class="p-kicker" id="standing-heading">회칙 지위</p>
    <p class="label">
      {MEMBER_STANDING_LABELS[standing.standing]} · 활동 {standing.records}회
    </p>
  </section>
{/if}

<style>
  .standing {
    margin-bottom: 28px;
    padding-bottom: 24px;
    border-bottom: 1px solid var(--rule);
  }
  .count {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 2.25rem;
    font-weight: 700;
    line-height: 1.2;
    color: var(--ink);
  }
  .of {
    font-size: var(--text-lead);
    font-weight: 400;
    color: var(--section-no);
  }
  .bar {
    display: flex;
    gap: 6px;
    margin-top: 12px;
  }
  .step {
    flex: 1;
    height: 8px;
    background: var(--rule);
  }
  .step.filled {
    background: var(--accent);
  }
  .note {
    margin: 12px 0 0;
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .label {
    margin: 0;
    font-family: var(--font-serif);
    font-size: var(--text-lead);
    font-weight: 600;
    color: var(--ink);
  }
</style>
