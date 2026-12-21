<script lang="ts">
  let { status = "", type = "badge" } = $props();

  // Bordered text, never a pill (DESIGN_BLUEPRINT §6). `tone` picks the
  // paper tag colour: accent = done/active, warn = waiting, danger = refused.
  const statusMap: Record<
    string,
    { label: string; tone: "accent" | "warn" | "danger" | "neutral" }
  > = {
    active: { label: "Active", tone: "accent" },
    approved: { label: "Approved", tone: "accent" },
    pending: { label: "Pending", tone: "warn" },
    expired: { label: "Expired", tone: "danger" },
    rejected: { label: "Rejected", tone: "danger" },
    draft: { label: "Draft", tone: "warn" },
    attended: { label: "Attended", tone: "accent" },
    absent: { label: "Absent", tone: "danger" },
    // Types
    세미나: { label: "Seminar", tone: "neutral" },
    스터디: { label: "Study", tone: "neutral" },
    회의: { label: "Meeting", tone: "neutral" },
    회식: { label: "Social", tone: "neutral" },
    Seminar: { label: "Seminar", tone: "neutral" },
  };

  const current = $derived(
    statusMap[status] || { label: status, tone: "warn" as const },
  );
</script>

{#if type === "tag"}
  <span class="p-tag tag">{current.label}</span>
{:else}
  <span
    class="p-tag status-badge {current.tone === 'neutral'
      ? ''
      : `p-tag--${current.tone}`}">{current.label}</span
  >
{/if}

<style>
  .p-tag {
    font-family: var(--font-mono);
    letter-spacing: 0.02em;
  }
</style>
