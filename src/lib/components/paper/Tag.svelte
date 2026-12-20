<script lang="ts">
  import type { Snippet } from "svelte";

  /** Status tag — bordered text (승인 대기, 현행, 원본 대기 …), never a pill. */
  let {
    tone = "neutral",
    class: klass = "",
    children,
  }: {
    tone?: "neutral" | "accent" | "warn" | "danger" | "muted";
    class?: string;
    children: Snippet;
  } = $props();
</script>

<span class="p-tag {tone === 'neutral' ? '' : `p-tag--${tone}`} {klass}"
  >{@render children()}</span
>
