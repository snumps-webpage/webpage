<script lang="ts">
  import { page } from "$app/state";
  import Sheet from "$lib/components/paper/Sheet.svelte";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import Button from "$lib/components/paper/Button.svelte";

  const TITLES: Record<number, [string, string]> = {
    404: ["찾을 수 없는 페이지", "요청한 페이지가 없습니다."],
    403: ["접근 제한", "이 페이지에 접근할 권한이 없습니다."],
    401: ["로그인 필요", "로그인한 상태에서만 볼 수 있는 페이지입니다."],
    503: [
      "일시적으로 이용 불가",
      "기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
    ],
  };
  const fallback: [string, string] = [
    "오류가 발생했습니다",
    "예상하지 못한 오류가 발생했습니다.",
  ];
  const text = $derived(TITLES[page.status] ?? fallback);
</script>

<Sheet as="article" class="error-paper">
  <PageHead title={text[0]} meta="오류 {page.status}">
    {#snippet lead()}
      <p>{text[1]}</p>
    {/snippet}
  </PageHead>
  <p class="error-message">
    {page.error?.message ||
      "문제가 계속되면 운영진에게 알려 주세요. 첫 화면으로 돌아갈 수 있습니다."}
  </p>
  <div class="error-actions">
    <Button href="/" variant="primary">첫 화면으로</Button>
    <Button onclick={() => history.back()}>뒤로 가기</Button>
  </div>
</Sheet>

<style>
  .error-message {
    margin: 24px 0 0;
    max-width: 40em;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    line-height: 1.8;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  .error-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 28px;
  }
</style>
