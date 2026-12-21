<script lang="ts">
  let {
    title = "완료되었습니다",
    description = "",
    buttonLabel = "홈으로 돌아가기",
    buttonLink = "/",
  } = $props();
</script>

<div class="success-screen">
  <p class="p-meta success-mark">접수 완료</p>
  <h2 class="success-title">{title}</h2>
  {#if description}
    <p class="success-desc">{description}</p>
  {/if}
  <a href={buttonLink} class="p-btn p-btn--primary">{buttonLabel}</a>
</div>

<style>
  .success-screen {
    display: grid;
    justify-items: start;
    gap: 10px;
    padding: 24px 0 28px 20px;
    border-left: 2px solid var(--success-ink);
  }
  .success-mark {
    color: var(--success-ink);
  }
  .success-title {
    margin: 0;
    font-family: var(--font-serif);
    font-size: clamp(1.25rem, 1.1rem + 0.8vw, 1.5rem);
    font-weight: 700;
    line-height: 1.4;
  }
  .success-desc {
    margin: 0 0 10px;
    max-width: 40em;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    line-height: 1.7;
    color: var(--ink-2);
  }
</style>
