<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Button or link styled as a button. `href` renders an <a>, otherwise a
   * <button> (type="button" unless given). Primary = navy fill + paper text;
   * secondary = 1px border; outline = navy border; quiet = text only.
   * Minimum touch target 44px (48px for size="lg").
   */
  let {
    href,
    variant = "secondary",
    size = "md",
    block = false,
    type = "button",
    class: klass = "",
    children,
    ...rest
  }: {
    href?: string;
    variant?: "primary" | "secondary" | "outline" | "quiet";
    size?: "md" | "lg";
    block?: boolean;
    type?: "button" | "submit" | "reset";
    class?: string;
    children: Snippet;
    [key: string]: unknown;
  } = $props();

  const classes = $derived(
    [
      "p-btn",
      variant !== "secondary" && `p-btn--${variant}`,
      size === "lg" && "p-btn--lg",
      block && "p-btn--block",
      klass,
    ]
      .filter(Boolean)
      .join(" "),
  );
</script>

{#if href}
  <a {href} class={classes} {...rest}>{@render children()}</a>
{:else}
  <button {type} class={classes} {...rest}>{@render children()}</button>
{/if}
