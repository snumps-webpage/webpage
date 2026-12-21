<script lang="ts">
  import { formatKstTime } from "$lib/domain/date-format";
  import type { DashboardTodayItem } from "$lib/domain/dashboard";

  /**
   * "오늘" — today's (KST) events the member can check in to now
   * (server/services/dashboard-today.ts). No check-in link: that address is
   * the presenter's at-venue secret (PRES-04), so the card only says where to
   * get it. The parent renders nothing when the list is empty.
   */
  let { items }: { items: DashboardTodayItem[] } = $props();

  const KIND_LABEL = { regular: "정기", irregular: "비정기" } as const;

  function detail(item: DashboardTodayItem): string {
    const what =
      item.type === "세미나" && item.kind
        ? `${KIND_LABEL[item.kind]} 세미나`
        : item.sessionNo !== null
          ? `${item.type} ${item.sessionNo}회차`
          : item.type;
    return [what, item.speakerLine || null].filter(Boolean).join(" · ");
  }
</script>

<section class="today" aria-label="오늘">
  {#each items as item (item.eventId)}
    <article class="today-item">
      <p class="p-meta">
        {["오늘", formatKstTime(item.startsAt), item.location]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <h2 class="today-title">{item.title}</h2>
      <p class="today-detail">{detail(item)}</p>
      <p class="today-how">
        출석 체크인은 현장에서 발표자가 알려 주는 링크로 합니다.
      </p>
    </article>
  {/each}
</section>

<style>
  .today {
    margin-bottom: 8px;
  }
  .today-item {
    padding: 26px 0;
    border-bottom: 1px solid var(--rule);
  }
  .today-item:first-child {
    padding-top: 0;
  }
  .p-meta {
    margin-bottom: 8px;
    font-size: var(--text-xs);
  }
  .today-title {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 1.5rem;
    font-weight: 700;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .today-detail {
    margin: 8px 0 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--ink-3);
  }
  .today-how {
    margin: 14px 0 0;
    padding-left: 10px;
    border-left: 2px solid var(--accent);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--ink-2);
  }
  @media (max-width: 599px) {
    .today-item {
      padding: 20px 0;
    }
    .today-title {
      font-size: 1.25rem;
    }
  }
</style>
