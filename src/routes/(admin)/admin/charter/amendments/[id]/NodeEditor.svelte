<script lang="ts">
  import NodeEditor from "./NodeEditor.svelte";
  import RefPicker from "./RefPicker.svelte";
  import {
    CHARTER_LIMITS as L,
    isRef,
    type CharterNode,
  } from "$lib/domain/charter";
  import {
    KIND_LABEL,
    canIndent,
    canMove,
    canOutdent,
    childKinds,
    padSegments,
    removeRefPiece,
    replaceTextPiece,
    setRefStyle,
  } from "$lib/domain/charter-editor";
  import type { EditorApi } from "./editor";

  let {
    node,
    siblings,
    index,
    parent,
    parentSiblings,
    editor,
  }: {
    node: CharterNode;
    siblings: CharterNode[];
    index: number;
    parent: CharterNode | null;
    parentSiblings: CharterNode[] | null;
    editor: EditorApi;
  } = $props();

  const label = $derived(editor.labelOf(node.id));
  const problems = $derived(editor.problemsOf(node.id));
  const change = $derived(editor.changed(node.id));
  const pieces = $derived(padSegments(node.text));
  const resolved = $derived(editor.resolve(pieces));
  const titled = $derived(node.kind === "chapter" || node.kind === "article");
  /** 장·조는 접어 둔다 — 회칙 전체를 한꺼번에 편집 칸으로 그리지 않는다 */
  const foldable = $derived(node.kind === "chapter" || node.kind === "article");
  const open = $derived(!foldable || editor.isOpen(node.id));
  const hasText = $derived(node.kind !== "chapter");
  const kinds = $derived(childKinds(node));

  const rows = (s: string) =>
    Math.min(8, Math.max(1, Math.ceil(s.length / 40)));
  const caret = (piece: number, el: HTMLTextAreaElement) =>
    editor.rememberCaret(node.id, piece, el.selectionStart ?? el.value.length);
</script>

<div
  class="node"
  data-kind={node.kind}
  data-node-id={node.id}
  class:problem={problems.length > 0}
>
  <div class="node-head">
    {#if foldable}
      <button
        type="button"
        class="fold"
        aria-expanded={open}
        onclick={() => editor.toggle(node.id)}>{open ? "▾" : "▸"}</button
      >
    {/if}
    <span class="label">{label}</span>
    {#if titled && !open}
      <span class="title-preview">{node.title || "(제목 없음)"}</span>
    {/if}
    {#if change === "added"}<span class="tag added">신설</span>
    {:else if change === "changed"}<span class="tag changed">변경</span>{/if}
    {#if problems.length > 0}<span class="tag bad">문제 {problems.length}</span
      >{/if}
  </div>

  {#if open}
    {#if titled}
      <label class="field"
        >{KIND_LABEL[node.kind]} 제목
        <input
          value={node.title ?? ""}
          maxlength={L.title}
          oninput={(e) => editor.setTitle(node.id, e.currentTarget.value)}
        /></label
      >
    {/if}
    {#if hasText}
      <div class="text" aria-label="{label} 본문">
        {#each pieces as piece, i (i)}
          {#if isRef(piece)}
            {@const part = resolved[i]}
            <span
              class="ref-chip"
              class:bad={part.kind === "ref" && part.problem !== null}
            >
              <span>{part.text}</span>
              {#if editor.targets.find((t) => t.id === piece.ref)?.kind === "paragraph"}
                <select
                  aria-label="참조 표기"
                  value={piece.style ?? ""}
                  onchange={(e) =>
                    editor.setText(
                      node.id,
                      setRefStyle(
                        node.text,
                        i,
                        e.currentTarget.value === "paragraph"
                          ? "paragraph"
                          : undefined,
                      ),
                    )}
                >
                  <option value="">조·항</option>
                  <option value="paragraph">항만</option>
                </select>
              {/if}
              <button
                type="button"
                class="chip-x"
                aria-label="참조 빼기"
                onclick={() =>
                  editor.setText(node.id, removeRefPiece(node.text, i))}
                >×</button
              >
            </span>
          {:else}
            <textarea
              rows={rows(piece.t)}
              value={piece.t}
              placeholder={pieces.length === 1 ? "본문" : ""}
              oninput={(e) => {
                editor.setText(
                  node.id,
                  replaceTextPiece(node.text, i, e.currentTarget.value),
                );
                caret(i, e.currentTarget);
              }}
              onkeyup={(e) => caret(i, e.currentTarget)}
              onclick={(e) => caret(i, e.currentTarget)}
              onfocus={(e) => caret(i, e.currentTarget)}></textarea>
          {/if}
        {/each}
      </div>
    {/if}

    {#if problems.length > 0}
      <ul class="problems">
        {#each problems as p, i (i)}<li>{p}</li>{/each}
      </ul>
    {/if}

    <div class="tools" role="group" aria-label="{label} 편집">
      <button
        type="button"
        title="위로"
        aria-label="{label} 위로"
        disabled={!canMove(siblings, index, -1, parent, parentSiblings)}
        onclick={() => editor.move(node.id, -1)}>↑</button
      >
      <button
        type="button"
        title="아래로"
        aria-label="{label} 아래로"
        disabled={!canMove(siblings, index, 1, parent, parentSiblings)}
        onclick={() => editor.move(node.id, 1)}>↓</button
      >
      {#if node.kind === "paragraph" || node.kind === "item" || node.kind === "subitem"}
        <button
          type="button"
          title="내어쓰기"
          disabled={!canOutdent(node, parent)}
          onclick={() => editor.outdent(node.id)}>← 내어쓰기</button
        >
        <button
          type="button"
          title="들여쓰기"
          disabled={!canIndent(node, siblings[index - 1])}
          onclick={() => editor.indent(node.id)}>들여쓰기 →</button
        >
      {/if}
      <button type="button" onclick={() => editor.addSibling(node.id)}
        >+ {KIND_LABEL[node.kind]} (아래)</button
      >
      {#each kinds as k (k)}
        <button type="button" onclick={() => editor.addChild(node.id, k)}
          >+ 하위 {KIND_LABEL[k]}</button
        >
      {/each}
      {#if hasText}
        <button
          type="button"
          aria-expanded={editor.pickerOpenFor === node.id}
          onclick={() =>
            editor.openPicker(
              editor.pickerOpenFor === node.id ? null : node.id,
            )}>참조 넣기</button
        >
      {/if}
      <button
        type="button"
        class="danger"
        onclick={() => editor.remove(node.id)}>삭제</button
      >
    </div>

    {#if editor.pickerOpenFor === node.id}
      <RefPicker {editor} nodeId={node.id} />
    {/if}

    {#if node.children.length > 0}
      <div class="children">
        {#each node.children as child, i (child.id)}
          <NodeEditor
            node={child}
            siblings={node.children}
            index={i}
            parent={node}
            parentSiblings={siblings}
            {editor}
          />
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .node {
    border-left: 2px solid var(--latex-rule);
    padding: 0.35rem 0 0.35rem 0.55rem;
    margin: 0.3rem 0;
    min-width: 0;
  }
  .node[data-kind="chapter"] {
    border-left-width: 4px;
  }
  .node.problem {
    border-left-color: var(--color-danger-text, #b00);
  }
  .node-head {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: baseline;
  }
  .fold {
    border: 0;
    background: none;
    color: var(--latex-text);
    cursor: pointer;
    padding: 0 0.2rem;
    font-size: 0.9rem;
    min-width: 1.6rem;
    min-height: 1.6rem;
  }
  .label {
    font-weight: 700;
    font-family: var(--font-mono);
    font-size: 0.85rem;
  }
  .title-preview {
    font-size: 0.85rem;
  }
  .tag {
    font-family: var(--font-mono);
    font-size: 0.62rem;
    padding: 0.05rem 0.35rem;
    border: 1px solid currentColor;
  }
  .tag.added,
  .tag.changed {
    color: var(--latex-accent);
  }
  .tag.bad {
    color: var(--color-danger-text, #b00);
  }
  .field {
    display: grid;
    gap: 0.2rem;
    font-size: 0.75rem;
    margin: 0.35rem 0;
  }
  .text {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    align-items: flex-start;
    margin: 0.35rem 0;
  }
  textarea {
    flex: 1 1 12rem;
    min-width: 0;
    width: 100%;
  }
  input,
  textarea,
  select {
    padding: 0.4rem 0.55rem;
    border: 1px solid var(--latex-rule);
    background: var(--latex-bg);
    color: var(--latex-text);
    font-family: var(--font-body);
    font-size: 0.9rem;
    max-width: 100%;
  }
  .ref-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.2rem 0.4rem;
    border: 1px solid var(--latex-accent);
    color: var(--latex-accent);
    font-size: 0.85rem;
    white-space: nowrap;
  }
  .ref-chip.bad {
    border-color: var(--color-danger-text, #b00);
    color: var(--color-danger-text, #b00);
  }
  .ref-chip select {
    padding: 0.1rem;
    font-size: 0.75rem;
  }
  .chip-x {
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
    font-size: 1rem;
    min-width: 1.5rem;
    min-height: 1.5rem;
  }
  .problems {
    margin: 0.2rem 0;
    padding-left: 1.1rem;
    color: var(--color-danger-text, #b00);
    font-size: 0.78rem;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin: 0.3rem 0;
  }
  .tools button {
    border: 1px solid var(--latex-rule);
    background: transparent;
    color: var(--latex-text);
    font-size: 0.72rem;
    padding: 0.3rem 0.5rem;
    min-height: 2rem;
    cursor: pointer;
  }
  .tools button:hover:not(:disabled) {
    background: var(--latex-text);
    color: var(--latex-bg);
  }
  .tools button:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .tools .danger {
    color: var(--color-danger-text, #b00);
  }
  .children {
    margin-left: 0.2rem;
  }
</style>
