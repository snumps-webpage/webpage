<script lang="ts">
  import type { EditorApi } from "./editor";

  let { editor, nodeId }: { editor: EditorApi; nodeId: string } = $props();

  let query = $state("");
  const SHOWN = 40;
  const matches = $derived.by(() => {
    const q = query.trim().replace(/\s+/g, "");
    const list = editor.targets.filter((t) => t.id !== nodeId);
    if (!q) return list;
    return list.filter((t) =>
      `${t.label}${t.hint}`.replace(/\s+/g, "").includes(q),
    );
  });
</script>

<div class="picker" role="dialog" aria-label="참조할 조문 고르기">
  <label class="p-control"
    ><span class="p-label">참조할 조문 찾기</span>
    <input
      class="p-input p-input--sm"
      type="search"
      bind:value={query}
      placeholder="예: 제16조, 임기"
      autocomplete="off"
    /></label
  >
  <p class="hint">
    번호는 지금 초안 기준입니다. 고르면 마지막으로 커서를 둔 자리에 들어갑니다.
  </p>
  <ul>
    {#each matches.slice(0, SHOWN) as t (t.id)}
      <li>
        {#each t.styles as style (style ?? "default")}
          <button
            type="button"
            onclick={() => {
              editor.insertRef(nodeId, t, style);
              editor.openPicker(null);
            }}
            ><strong>{editor.styleLabel(t, style)}</strong>
            {#if style === null}<span>{t.hint}</span>{/if}</button
          >
        {/each}
      </li>
    {:else}
      <li class="hint">맞는 조문이 없습니다.</li>
    {/each}
  </ul>
  {#if matches.length > SHOWN}
    <p class="hint">
      {matches.length - SHOWN}개 더 있습니다. 검색어를 더 적어 주세요.
    </p>
  {/if}
  <button
    type="button"
    class="close p-btn p-btn--sm"
    onclick={() => editor.openPicker(null)}>닫기</button
  >
</div>

<style>
  .picker {
    display: grid;
    gap: 8px;
    margin: 8px 0;
    padding: 12px 14px;
    border: 1px solid var(--rule);
    border-left: 2px solid var(--accent);
    background: var(--paper);
    font-family: var(--font-sans);
  }
  .hint {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--ink-3);
  }
  ul {
    max-height: 16rem;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
    border-top: 1px solid var(--rule);
  }
  li {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  li.hint {
    padding: 8px 0;
  }
  li button {
    flex: 1 1 auto;
    min-height: 36px;
    padding: 6px 4px;
    border: 0;
    border-bottom: 1px solid var(--rule-row);
    background: transparent;
    color: var(--ink);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    text-align: left;
    cursor: pointer;
  }
  li button strong {
    font-family: var(--font-serif);
    font-weight: 600;
  }
  li button span {
    margin-left: 6px;
    color: var(--meta);
  }
  li button:hover {
    background: var(--accent-wash);
  }
  .close {
    justify-self: start;
  }
</style>
