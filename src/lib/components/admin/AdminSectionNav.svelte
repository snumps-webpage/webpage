<script lang="ts">
  import { tick } from "svelte";
  import { page } from "$app/state";
  import { afterNavigate } from "$app/navigation";

  /**
   * Admin section navigation (paper style). Wide (≥ 720px of its own width):
   * a row of text links under the site header; the current section carries
   * the 2px navy underline. Narrow: one compact button naming the current
   * section that discloses the full list (aria-expanded / aria-controls,
   * focus into the list on open, Escape closes and returns focus).
   */
  const ITEMS: readonly { href: string; label: string; also?: string[] }[] = [
    { href: "/admin", label: "운영 대시보드" },
    { href: "/admin/members", label: "회원·역할" },
    { href: "/admin/executives", label: "임원진" },
    { href: "/admin/activities", label: "활동 기록" },
    {
      href: "/admin/seminars",
      label: "세미나",
      also: ["/admin/seminar-series"],
    },
    { href: "/admin/speakers", label: "외부 연사" },
    { href: "/admin/studies", label: "스터디" },
    { href: "/admin/gallery", label: "갤러리" },
    { href: "/admin/charter", label: "회칙 개정" },
    { href: "/admin/events/new", label: "이벤트 생성" },
    { href: "/admin/events/connect", label: "활동 연결" },
    { href: "/admin/mail", label: "자동 메일" },
    { href: "/admin/mail/broadcast", label: "메일 업로드" },
  ];

  const current = $derived.by(() => {
    const path = page.url?.pathname ?? "";
    let best = "";
    let bestLength = 0;
    for (const item of ITEMS)
      for (const prefix of [item.href, ...(item.also ?? [])])
        if (
          (path === prefix || path.startsWith(`${prefix}/`)) &&
          prefix.length > bestLength
        ) {
          best = item.href;
          bestLength = prefix.length;
        }
    return best;
  });
  const currentLabel = $derived(
    ITEMS.find((item) => item.href === current)?.label ?? "관리 메뉴",
  );

  let open = $state(false);
  let button: HTMLButtonElement | undefined = $state();
  let list: HTMLUListElement | undefined = $state();

  async function toggle() {
    open = !open;
    if (open) {
      await tick();
      list?.querySelector<HTMLElement>("a")?.focus();
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      open = false;
      button?.focus();
    }
  }

  afterNavigate(() => (open = false));
</script>

<svelte:window onkeydown={onKeydown} />

<nav class="admin-nav" class:open aria-label="관리자 레코드 탐색">
  <div class="admin-nav__bar">
    <span class="admin-nav__mark p-mono" aria-hidden="true">ADMIN</span>
    <button
      bind:this={button}
      type="button"
      class="admin-nav__toggle"
      aria-expanded={open}
      aria-controls="admin-nav-list"
      onclick={toggle}
      ><span class="p-visually-hidden">관리 메뉴: </span>{currentLabel}
      <svg
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"><path d="M3 5l4 4 4-4" /></svg
      ></button
    >
  </div>
  <ul id="admin-nav-list" bind:this={list}>
    {#each ITEMS as item (item.href)}
      <li>
        <a
          href={item.href}
          aria-current={item.href === current ? "page" : undefined}
          >{item.label}</a
        >
      </li>
    {/each}
  </ul>
</nav>

<style>
  .admin-nav {
    container-type: inline-size;
    margin: 0 0 32px;
    border-bottom: 1px solid var(--rule);
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .admin-nav__bar {
    display: none;
  }
  .admin-nav__mark {
    padding: 2px 6px;
    border: 1px solid var(--rule);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 0 2px;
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
    white-space: nowrap;
  }
  li:first-child a {
    padding-left: 0;
  }
  a[aria-current="page"] {
    color: var(--ink);
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .admin-nav__toggle {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: var(--touch);
    padding: 0 12px;
    border: 1px solid var(--rule-button);
    background: transparent;
    color: var(--ink);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    cursor: pointer;
  }
  .open .admin-nav__toggle svg {
    transform: rotate(180deg);
  }
  @container (max-width: 719px) {
    .admin-nav__bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 10px;
    }
    ul {
      display: none;
    }
    .open ul {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      padding: 4px 0 10px;
      border-top: 1px solid var(--rule);
    }
    li:first-child a {
      padding-left: 10px;
    }
    a {
      padding: 0 10px;
    }
  }
  @media (max-width: 599px) {
    .admin-nav {
      margin-bottom: 20px;
    }
  }
</style>
