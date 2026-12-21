<script lang="ts">
  interface Props {
    width?: string;
    height?: string;
    borderRadius?: string;
    className?: string;
  }

  let {
    width = "100%",
    height = "1rem",
    borderRadius = "0",
    className = "",
  }: Props = $props();
</script>

<div
  class="skeleton {className}"
  aria-hidden="true"
  style="width: {width}; height: {height}; border-radius: {borderRadius};"
></div>

<style>
  /* A dashed placeholder; a slow fade is the only motion (off when reduced). */
  .skeleton {
    display: inline-block;
    border: 1px dashed var(--rule-button);
    background: var(--rule-row);
    animation: pulse 1.6s ease-in-out infinite alternate;
  }

  @keyframes pulse {
    from {
      opacity: 0.45;
    }
    to {
      opacity: 0.9;
    }
  }
</style>
