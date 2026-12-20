<script lang="ts">
  import type { Snippet } from "svelte";
  import { tick } from "svelte";
  import { page } from "$app/state";
  import { afterNavigate } from "$app/navigation";
  import logo from "$lib/assets/favicon.svg";
  import type { NavGroup, NavItem } from "./types";

  /**
   * Site header. Wide (≥ 880px of its own width): logo + "SNUMPS" and a text
   * nav; the current page carries a 2px navy underline (aria-current).
   * Narrow: logo, an optional primary action and a menu button (≡) that
   * discloses the grouped menu. The disclosure is a real one: aria-expanded /
   * aria-controls, focus moves into the menu on open, Escape closes it and
   * returns focus to the button, and navigating closes it.
   */
  let {
    items,
    groups,
    actions,
    phoneAction,
    menuFooter,
    label = "주 메뉴",
  }: {
    items: NavItem[];
    groups: NavGroup[];
    /** wide only: after the nav (로그인, ADMIN, 로그아웃) */
    actions?: Snippet;
    /** narrow only: next to the menu button (로그인) */
    phoneAction?: Snippet;
    /** inside the open menu, below the groups (로그아웃) */
    menuFooter?: Snippet;
    label?: string;
  } = $props();

  let open = $state(false);
  let button: HTMLButtonElement | undefined = $state();
  let panel: HTMLDivElement | undefined = $state();

  /** Longest matching prefix wins: /about/charter/history → 회칙, not 소개. */
  const currentHref = $derived.by(() => {
    const path = page.url?.pathname ?? "";
    const all = [...items, ...groups.flatMap((g) => g.items)].map(
      (i) => i.href,
    );
    let best = "";
    for (const href of all) {
      const hit =
        href === "/"
          ? path === "/"
          : path === href || path.startsWith(`${href}/`);
      if (hit && href.length > best.length) best = href;
    }
    return best;
  });

  async function toggle() {
    open = !open;
    if (open) {
      await tick();
      panel?.querySelector<HTMLElement>("a, button")?.focus();
    }
  }

  function close(returnFocus: boolean) {
    if (!open) return;
    open = false;
    if (returnFocus) button?.focus();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      close(true);
    }
  }

  afterNavigate(() => close(false));
</script>

<svelte:window onkeydown={onKeydown} />

<header class="p-site-header">
  <div class="p-site-header__bar">
    <a class="p-site-header__brand" href="/">
      <img src={logo} alt="" width="34" height="34" />
      <span>SNUMPS</span>
    </a>

    <nav class="p-site-header__wide" aria-label={label}>
      {#each items as item (item.href)}
        <a
          href={item.href}
          class="p-site-header__link"
          class:mono={item.mono}
          aria-current={item.href === currentHref ? "page" : undefined}
          >{item.label}</a
        >
      {/each}
      {#if actions}<span class="p-site-header__actions"
          >{@render actions()}</span
        >{/if}
    </nav>

    <div class="p-site-header__narrow">
      {@render phoneAction?.()}
      <button
        bind:this={button}
        type="button"
        class="p-site-header__menu-btn"
        aria-expanded={open}
        aria-controls="site-menu"
        aria-label={open ? "메뉴 닫기" : "메뉴 열기"}
        onclick={toggle}
      >
        <svg
          aria-hidden="true"
          width="22"
          height="22"
          viewBox="0 0 22 22"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
        >
          {#if open}
            <path d="M5 5l12 12M17 5L5 17" />
          {:else}
            <path d="M3 6h16M3 11h16M3 16h16" />
          {/if}
        </svg>
      </button>
    </div>
  </div>

  <div
    id="site-menu"
    class="p-site-header__panel"
    bind:this={panel}
    hidden={!open}
  >
    <nav aria-label="전체 메뉴">
      {#each groups as group (group.label)}
        <section class="p-site-header__group">
          <h2>{group.label}</h2>
          <ul>
            {#each group.items as item (item.href)}
              <li>
                <a
                  href={item.href}
                  aria-current={item.href === currentHref ? "page" : undefined}
                  >{item.label}</a
                >
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </nav>
    {#if menuFooter}<div class="p-site-header__panel-foot">
        {@render menuFooter()}
      </div>{/if}
  </div>
</header>

<style>
  .p-site-header {
    container-type: inline-size;
    border-bottom: 1px solid var(--rule);
    background: var(--paper);
    font-family: var(--font-sans);
  }
  .p-site-header__bar {
    box-sizing: border-box;
    max-width: var(--sheet-max);
    margin-inline: auto;
    padding: 16px var(--sheet-pad);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .p-site-header__brand {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 12px;
    min-height: var(--touch);
    color: var(--ink);
    text-decoration: none;
  }
  .p-site-header__brand img {
    display: block;
    width: 34px;
    height: 34px;
  }
  .p-site-header__brand span {
    font-family: var(--font-serif);
    font-size: 1.125rem;
    font-weight: 700;
  }
  .p-site-header__wide {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    font-size: var(--text-ui);
  }
  .p-site-header__link {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch);
    padding: 0 12px;
    text-decoration: none;
  }
  .p-site-header__link.mono {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
  .p-site-header__link[aria-current="page"],
  .p-site-header__panel a[aria-current="page"] {
    color: var(--ink);
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .p-site-header__actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: 8px;
  }
  .p-site-header__narrow {
    display: none;
    align-items: center;
    gap: 4px;
  }
  .p-site-header__menu-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--touch);
    height: var(--touch);
    min-width: var(--touch);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ink);
    cursor: pointer;
  }
  .p-site-header__panel {
    box-sizing: border-box;
    max-width: var(--sheet-max);
    margin-inline: auto;
    padding: 4px var(--sheet-pad) 20px;
    border-top: 1px solid var(--rule);
  }
  .p-site-header__panel[hidden] {
    display: none;
  }
  .p-site-header__group + .p-site-header__group {
    margin-top: 8px;
  }
  .p-site-header__group h2 {
    margin: 14px 0 2px;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-weight: 400;
    letter-spacing: 0.06em;
    color: var(--meta);
  }
  .p-site-header__group ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .p-site-header__group li {
    border-bottom: 1px solid var(--rule);
  }
  .p-site-header__panel a {
    display: flex;
    align-items: center;
    min-height: var(--touch);
    font-size: var(--text-ui);
    text-decoration: none;
  }
  .p-site-header__panel a[aria-current="page"] {
    box-shadow: inset 2px 0 0 var(--accent);
    padding-left: 10px;
  }
  .p-site-header__panel-foot {
    margin-top: 16px;
  }

  @container (max-width: 879px) {
    .p-site-header__bar {
      padding: 10px 16px;
    }
    .p-site-header__brand {
      gap: 10px;
    }
    .p-site-header__brand img {
      width: 30px;
      height: 30px;
    }
    .p-site-header__brand span {
      font-size: 1.0625rem;
    }
    .p-site-header__wide {
      display: none;
    }
    .p-site-header__narrow {
      display: flex;
    }
    .p-site-header__panel {
      padding-inline: 16px;
    }
  }
  @container (min-width: 880px) {
    .p-site-header__panel {
      display: none;
    }
  }
</style>
