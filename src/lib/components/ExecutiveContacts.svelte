<script lang="ts">
  import type {
    PublicExecutive,
    PublicExecutiveRoster,
  } from "$lib/domain/members";

  // Site-footer line of the current 회장단's public contacts.
  let {
    roster,
    loaded,
    pending = false,
  }: {
    roster: PublicExecutiveRoster | null;
    loaded: boolean;
    pending?: boolean;
  } = $props();

  const executives = $derived<
    Array<{
      title: PublicExecutive["title"];
      executive: PublicExecutive | null;
    }>
  >([
    { title: "회장", executive: roster?.president ?? null },
    { title: "부회장", executive: roster?.vicePresident ?? null },
  ]);

  function phoneHref(phone: string) {
    return `tel:${phone.replace(/[^\d+]/g, "")}`;
  }
</script>

{#if pending || !loaded}
  <div class="executive-lookup-status executive-footer" role="status">
    {#if pending}운영진 정보를 확인하고 있습니다.
    {:else}운영진 정보를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.{/if}
  </div>
{:else}
  <div class="executive-footer" aria-label="SNUMPS 운영진 공개 연락처">
    {#each executives as { title, executive }, index (title)}
      {#if index > 0}
        <span class="footer-sep" aria-hidden="true">|</span>
      {/if}
      <span class="executive-contact">
        <span class="executive-title">{title}:</span>
        <span>{executive?.name ?? "공석"}</span>
        {#if executive?.phone}
          <a href={phoneHref(executive.phone)}>{executive.phone}</a>
        {/if}
        {#if executive?.email}
          <a href={`mailto:${executive.email}`}>{executive.email}</a>
        {/if}
      </span>
    {/each}
  </div>
{/if}

<style>
  .executive-lookup-status {
    color: var(--ink-3);
    font-size: 0.8rem;
    line-height: 1.6;
  }
  .executive-title {
    user-select: none;
  }

  .executive-footer {
    display: contents;
  }

  .executive-contact {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    flex-wrap: wrap;
  }

  .executive-contact a {
    white-space: nowrap;
  }

  @media (max-width: 720px) {
    .executive-footer {
      display: flex;
      justify-content: center;
      align-items: center;
      flex-wrap: wrap;
      column-gap: 0.38rem;
      row-gap: 0.2rem;
    }

    .executive-contact {
      justify-content: center;
    }
  }
</style>
