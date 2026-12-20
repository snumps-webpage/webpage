<script lang="ts">
  // Legacy manuscript styles stay for the member/admin pages (stages 2–3);
  // the paper system loads after them so its base rules win.
  import "$lib/manuscript.css";
  import "$lib/styles/paper.css";
  import favicon from "$lib/assets/favicon.svg";
  import { page, navigating } from "$app/state";
  import { onNavigate } from "$app/navigation";
  import { signOut } from "@auth/sveltekit/client";
  import ExecutiveContacts from "$lib/components/ExecutiveContacts.svelte";
  import Toasts from "$lib/components/Toasts.svelte";
  import SiteHeader from "$lib/components/paper/SiteHeader.svelte";
  import SiteFooter from "$lib/components/paper/SiteFooter.svelte";
  import Button from "$lib/components/paper/Button.svelte";
  import { toExecutiveRoster } from "$lib/domain/executive-roster";
  import { siteNavigation } from "$lib/public-navigation";

  let { children } = $props();
  const session = $derived(page.data.session);
  const isWithdrawn = $derived(page.data.memberStatus === "withdrawn");
  const nav = $derived(
    siteNavigation({
      member: !!session?.user && !isWithdrawn,
      admin: page.data.isAdmin === true,
      presenter: page.data.hasPresenterEvents === true,
    }),
  );

  onNavigate((navigation) => {
    if (!document.startViewTransition) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    return new Promise((resolve) => {
      document.startViewTransition(async () => {
        resolve();
        await navigation.complete;
      });
    });
  });
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
  <title>서울대학교 수학문제연구회 SNUMPS</title>
</svelte:head>

<a class="skip-link" href="#main">본문으로 건너뛰기</a>

{#if navigating.to}
  <div class="loading-bar" role="presentation"></div>
{/if}

<SiteHeader items={nav.items} groups={nav.groups}>
  {#snippet actions()}
    {#if session?.user}
      <Button variant="secondary" onclick={() => signOut()}>로그아웃</Button>
    {:else}
      <Button href="/login" variant="outline">로그인</Button>
    {/if}
  {/snippet}
  {#snippet phoneAction()}
    {#if !session?.user}
      <Button href="/login" variant="outline" class="header-login"
        >로그인</Button
      >
    {/if}
  {/snippet}
  {#snippet menuFooter()}
    {#if session?.user}
      <Button variant="secondary" block onclick={() => signOut()}
        >로그아웃</Button
      >
    {/if}
  {/snippet}
</SiteHeader>

<main id="main" tabindex="-1">
  {@render children()}
</main>

<Toasts />

<SiteFooter
  links={[
    { href: "https://instagram.com/snu_mps", label: "Instagram" },
    { href: "https://www.youtube.com/@snu_mps", label: "YouTube" },
  ]}
>
  {#snippet contacts()}
    <ExecutiveContacts
      roster={toExecutiveRoster(page.data.executives)}
      loaded={page.data.executives != null}
      variant="footer"
    />
  {/snippet}
</SiteFooter>

<style>
  main {
    flex: 1 0 auto;
    width: 100%;
  }
  main:focus {
    outline: none;
  }
  .skip-link {
    position: absolute;
    top: -100px;
    left: 16px;
    z-index: 100;
    padding: 10px 16px;
    background: var(--accent);
    color: var(--paper);
    font-family: var(--font-sans);
  }
  .skip-link:focus {
    top: 8px;
  }
  .loading-bar {
    position: fixed;
    inset: 0 0 auto;
    z-index: 60;
    height: 2px;
    background: var(--accent);
    transform-origin: left;
    animation: loading 1.2s ease-out infinite;
  }
  @keyframes loading {
    from {
      transform: scaleX(0);
    }
    to {
      transform: scaleX(1);
    }
  }
  :global(.header-login) {
    min-height: var(--touch);
    padding-inline: 12px !important;
    font-size: 0.875rem !important;
  }
</style>
