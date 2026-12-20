<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Guest-home cover: kicker, title, lead and actions over golden-rectangle and
   * spiral construction lines (right side; a small corner figure on phones).
   * Full-bleed; closed by the strong ink rule. Decorative SVG is aria-hidden.
   */
  let {
    kicker = "",
    label = "표지",
    title,
    lead,
    actions,
  }: {
    /** mono line above the title; a snippet may carry wide/narrow variants */
    kicker?: string | Snippet;
    label?: string;
    title: Snippet;
    lead?: Snippet;
    actions?: Snippet;
  } = $props();
</script>

<section class="p-cover" aria-label={label}>
  <svg
    class="p-cover__lines"
    aria-hidden="true"
    focusable="false"
    viewBox="0 0 1618 1000"
    preserveAspectRatio="xMaxYMid slice"
  >
    <g fill="none" stroke="currentColor" stroke-opacity="0.16">
      <rect x="618" y="0" width="1000" height="1000" />
      <rect x="0" y="0" width="618" height="618" />
      <rect x="236" y="618" width="382" height="382" />
      <rect x="0" y="764" width="236" height="236" />
      <rect x="90" y="618" width="146" height="146" />
      <path
        d="M1618 1000 A1000 1000 0 0 0 618 0 A618 618 0 0 0 0 618 A382 382 0 0 0 382 1000 A236 236 0 0 0 618 764"
        stroke-opacity="0.32"
      />
    </g>
    <g
      class="p-cover__ratios"
      font-family="IBM Plex Mono, monospace"
      font-size="22"
      fill="currentColor"
      fill-opacity="0.45"
    >
      <text x="1100" y="980">1</text>
      <text x="300" y="600">0.618</text>
      <text x="410" y="980">0.382</text>
    </g>
  </svg>
  <!-- phone: the smaller corner figure from P-Landing -->
  <svg
    class="p-cover__lines-narrow"
    aria-hidden="true"
    focusable="false"
    viewBox="0 0 1618 1000"
  >
    <g fill="none" stroke="currentColor" stroke-opacity="0.16">
      <rect x="618" y="0" width="1000" height="1000" />
      <rect x="0" y="0" width="618" height="618" />
      <rect x="236" y="618" width="382" height="382" />
      <path
        d="M1618 1000 A1000 1000 0 0 0 618 0 A618 618 0 0 0 0 618 A382 382 0 0 0 382 1000"
        stroke-opacity="0.32"
      />
    </g>
  </svg>
  <div class="p-cover__body">
    <div class="p-cover__text">
      {#if typeof kicker === "function"}<p class="p-cover__kicker">
          {@render kicker()}
        </p>{:else if kicker}<p class="p-cover__kicker">{kicker}</p>{/if}
      <h1 class="p-cover__title">{@render title()}</h1>
      {#if lead}<div class="p-cover__lead">{@render lead()}</div>{/if}
      {#if actions}<div class="p-cover__actions">{@render actions()}</div>{/if}
    </div>
  </div>
</section>

<style>
  .p-cover {
    position: relative;
    overflow: hidden;
    border-bottom: 2px solid var(--rule-strong);
    color: var(--ink);
    container-type: inline-size;
  }
  .p-cover__lines {
    position: absolute;
    top: 0;
    right: 0;
    width: 62%;
    height: 100%;
    color: var(--accent);
    stroke-width: 1.4;
    pointer-events: none;
  }
  .p-cover__lines-narrow {
    display: none;
    position: absolute;
    right: -120px;
    bottom: -20px;
    width: 420px;
    height: 260px;
    color: var(--accent);
    stroke-width: 3;
    pointer-events: none;
  }
  /* buttons stay legible over the construction lines */
  .p-cover__actions :global(.p-btn:not(.p-btn--primary)) {
    background: var(--paper);
  }
  .p-cover__body {
    position: relative;
    box-sizing: border-box;
    max-width: var(--sheet-max);
    margin-inline: auto;
    padding: 96px var(--sheet-pad) 88px;
    display: grid;
    grid-template-columns: var(--golden);
    column-gap: var(--gutter);
  }
  .p-cover__text {
    min-width: 0;
  }
  .p-cover__kicker {
    margin: 0 0 22px;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    letter-spacing: 0.06em;
    color: var(--meta);
  }
  .p-cover__title {
    margin: 0;
    font-family: var(--font-serif);
    font-size: clamp(2.375rem, 1.4rem + 3.6vw, 3.875rem);
    font-weight: 700;
    line-height: 1.16;
    letter-spacing: -0.02em;
  }
  .p-cover__lead {
    max-width: 560px;
    margin-top: 26px;
    font-size: var(--text-lead);
    line-height: 1.8;
    color: var(--ink-2);
  }
  .p-cover__lead :global(p) {
    margin: 0;
  }
  .p-cover__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 36px;
  }
  @container (max-width: 719px) {
    .p-cover__lines {
      display: none;
    }
    .p-cover__lines-narrow {
      display: block;
    }
    .p-cover__body {
      grid-template-columns: minmax(0, 1fr);
      padding-block: 48px 40px;
    }
    .p-cover__kicker {
      margin-bottom: 16px;
      font-size: 0.6875rem;
    }
    .p-cover__lead {
      margin-top: 18px;
      font-size: var(--text-body);
    }
    .p-cover__actions {
      flex-direction: column;
      gap: 10px;
      margin-top: 26px;
    }
    .p-cover__actions :global(.p-btn) {
      width: 100%;
      min-height: 50px;
    }
  }
</style>
