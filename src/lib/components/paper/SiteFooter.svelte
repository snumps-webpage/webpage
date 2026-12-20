<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Site footer: strong 2px ink rule on top, copyright on the left and the
   * contact line (mono) plus external links on the right.
   */
  let {
    contacts,
    links = [],
  }: {
    contacts?: Snippet;
    links?: { href: string; label: string }[];
  } = $props();
</script>

<footer class="p-site-footer">
  <div class="p-site-footer__bar">
    <p class="p-site-footer__copy">© 서울대학교 수학문제연구회 SNUMPS</p>
    <div class="p-site-footer__right">
      {#if contacts}<div class="p-site-footer__contacts">
          {@render contacts()}
        </div>{/if}
      {#if links.length}
        <ul class="p-site-footer__links">
          {#each links as link (link.href)}
            <li>
              <a href={link.href} target="_blank" rel="noopener noreferrer"
                >{link.label}</a
              >
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>
</footer>

<style>
  .p-site-footer {
    margin-top: auto;
    padding: 0;
    border-top: 2px solid var(--rule-strong);
    background: var(--paper);
    font-family: var(--font-sans);
  }
  .p-site-footer__bar {
    box-sizing: border-box;
    max-width: var(--sheet-max);
    margin-inline: auto;
    padding: 26px var(--sheet-pad) 40px;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 12px 24px;
    font-size: var(--text-sm);
    line-height: 1.8;
    color: var(--meta);
  }
  .p-site-footer__copy {
    margin: 0;
  }
  .p-site-footer__right {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 20px;
  }
  .p-site-footer__contacts {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 8px;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
  }
  .p-site-footer__contacts :global(a) {
    color: inherit;
  }
  .p-site-footer__contacts :global(a:hover) {
    color: var(--accent);
  }
  .p-site-footer__links {
    display: flex;
    gap: 16px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
  }
  .p-site-footer__links a {
    display: inline-flex;
    align-items: center;
    min-height: 24px;
    color: inherit;
  }
  .p-site-footer__links a:hover {
    color: var(--accent);
  }
  @media (max-width: 599px) {
    .p-site-footer__bar {
      flex-direction: column;
      padding-block: 22px 32px;
      font-size: var(--text-xs);
    }
  }
</style>
