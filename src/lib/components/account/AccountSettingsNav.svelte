<script lang="ts">
  import { page } from "$app/state";

  let {
    current,
  }: { current: "notifications" | "executive-profile" | "withdraw" } = $props();
  // settings/+layout.server.ts — 회장·부회장 이력이 있을 때만
  const showExecutiveProfile = $derived(
    page.data.showExecutiveProfile === true,
  );
</script>

<!-- Same look as paper/SectionNav; the current page comes from `current`. -->
<nav class="p-section-nav settings-nav" aria-label="회원 설정">
  <ul>
    <li>
      <a
        href="/settings/notifications"
        aria-current={current === "notifications" ? "page" : undefined}
        >공지 수신</a
      >
    </li>
    {#if showExecutiveProfile}
      <li>
        <a
          href="/settings/executive-profile"
          aria-current={current === "executive-profile" ? "page" : undefined}
          >공개 프로필</a
        >
      </li>
    {/if}
    <li>
      <a
        href="/settings/withdraw"
        aria-current={current === "withdraw" ? "page" : undefined}>회원 탈퇴</a
      >
    </li>
  </ul>
</nav>

<style>
  .settings-nav {
    margin: 0 0 8px;
    border-bottom: 1px solid var(--rule);
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 0 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch);
    padding: 0 10px;
    text-decoration: none;
  }
  li:first-child a {
    padding-left: 0;
  }
  a[aria-current="page"] {
    color: var(--ink);
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
</style>
