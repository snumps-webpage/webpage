<script lang="ts" generics="T">
  import type { Snippet } from "svelte";
  import type { TableColumn } from "./types";

  /**
   * Booktabs table: 2px ink rules top and bottom, 1px ink rule under the
   * header, light row rules, no vertical rules, caption "표 n · …" above.
   * Under 560px of its own width the rows become a stacked list (each cell
   * prefixed by its column label; the rowHeader cell leads as the title).
   * Set `stack={false}` to scroll horizontally instead.
   */
  let {
    columns,
    rows,
    rowId,
    cell,
    caption = "",
    number,
    label,
    empty = "표시할 행이 없습니다.",
    stack = true,
    minWidth,
    rowClass,
    class: klass = "",
  }: {
    columns: TableColumn[];
    rows: T[];
    rowId: (row: T, index: number) => string;
    cell: Snippet<[T, TableColumn, number]>;
    caption?: string;
    number?: string | number;
    /** accessible name when there is no caption */
    label?: string;
    empty?: string;
    stack?: boolean;
    /** wide tables: scroll below this width when not stacking */
    minWidth?: string;
    rowClass?: (row: T) => string;
    class?: string;
  } = $props();

  const cls = (c: TableColumn) =>
    [
      c.align === "end" && "is-end",
      c.mono && "is-mono",
      c.narrow && `narrow-${c.narrow}`,
      c.class,
    ]
      .filter(Boolean)
      .join(" ") || undefined;
</script>

<div class="p-table-wrap {klass}">
  <div class="p-table-scroll">
    <table
      class="p-table p-dt"
      class:stack
      aria-label={caption || number != null ? undefined : label}
      style:min-width={stack ? undefined : minWidth}
    >
      {#if caption || number != null}
        <caption
          >{#if number != null}<span class="p-mono">표 {number}</span
            >{#if caption}<span aria-hidden="true">&nbsp;·&nbsp;</span
              >{/if}{/if}{caption}</caption
        >
      {/if}
      <thead>
        <tr>
          {#each columns as col (col.id)}
            <th scope="col" class={cls(col)}>{col.label}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each rows as row, i (rowId(row, i))}
          <tr class={rowClass?.(row)}>
            {#each columns as col (col.id)}
              {#if col.rowHeader}
                <th scope="row" class="p-dt__head {cls(col) ?? ''}"
                  >{@render cell(row, col, i)}</th
                >
              {:else}
                <td
                  class={cls(col)}
                  data-label={col.hideLabel ? undefined : col.label}
                  >{@render cell(row, col, i)}</td
                >
              {/if}
            {/each}
          </tr>
        {:else}
          <tr class="p-dt__empty-row">
            <td class="p-dt__empty" colspan={columns.length}>{empty}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>

<style>
  .p-dt__head {
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    font-weight: 600 !important;
  }
  .p-dt__empty {
    padding: 28px 0 !important;
    color: var(--meta);
    text-align: center;
  }
  @container (max-width: 559px) {
    .stack thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .stack,
    .stack tbody,
    .stack tr,
    .stack tbody > tr > * {
      display: block;
    }
    .stack caption {
      display: block;
    }
    .stack tbody > tr {
      padding: 14px 0;
      border-bottom: 1px solid var(--rule-row);
    }
    .stack tbody > tr:last-child {
      border-bottom: 0;
    }
    .stack tbody > tr > * {
      padding: 0 !important;
      border: 0 !important;
      text-align: left;
    }
    .stack tbody > tr > * + * {
      margin-top: 4px;
    }
    .stack tbody > tr > [data-label] {
      display: flex;
      flex-wrap: wrap;
      gap: 2px 10px;
      font-size: var(--text-sm);
      color: var(--ink-2);
    }
    .stack tbody > tr > [data-label]::before {
      content: attr(data-label);
      flex: 0 0 6.5em;
      font-family: var(--font-sans);
      color: var(--meta);
    }
    .stack .p-dt__head {
      font-size: 1rem;
    }
    .stack .narrow-hide {
      display: none !important;
    }
    .stack tbody > tr > .narrow-inline {
      display: inline-flex;
      margin: 4px 14px 0 0;
    }
    .stack tbody > tr > .narrow-inline::before {
      flex-basis: auto;
    }
  }
</style>
