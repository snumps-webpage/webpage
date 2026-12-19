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
  <label
    >참조할 조문 찾기
    <input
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
  <button type="button" class="close" onclick={() => editor.openPicker(null)}
    >닫기</button
  >
</div>

<style>
  .picker {
    border: 1px solid var(--latex-accent);
    padding: 0.5rem;
    margin: 0.3rem 0;
    background: var(--latex-bg);
  }
  label {
    display: grid;
    gap: 0.25rem;
    font-size: 0.78rem;
  }
  input {
    padding: 0.4rem 0.55rem;
    border: 1px solid var(--latex-rule);
    background: var(--latex-bg);
    color: var(--latex-text);
    max-width: 100%;
  }
  .hint {
    color: var(--latex-muted);
    font-size: 0.75rem;
    margin: 0.3rem 0;
  }
  ul {
    list-style: none;
    margin: 0.3rem 0;
    padding: 0;
    max-height: 16rem;
    overflow-y: auto;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
  li button {
    flex: 1 1 auto;
    text-align: left;
    border: 0;
    border-bottom: 1px solid var(--latex-rule);
    background: transparent;
    color: var(--latex-text);
    padding: 0.4rem 0.3rem;
    cursor: pointer;
    font-size: 0.82rem;
    min-height: 2.2rem;
  }
  li button span {
    color: var(--latex-muted);
    margin-left: 0.4rem;
  }
  li button:hover {
    background: color-mix(in srgb, var(--latex-accent) 12%, transparent);
  }
  .close {
    border: 1px solid var(--latex-rule);
    background: transparent;
    color: var(--latex-text);
    padding: 0.3rem 0.7rem;
    cursor: pointer;
    min-height: 2rem;
  }
</style>
