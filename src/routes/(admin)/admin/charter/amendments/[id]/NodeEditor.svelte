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
    {#if change === "added"}<span class="p-tag p-tag--accent">신설</span>
    {:else if change === "changed"}<span class="p-tag p-tag--accent">변경</span
      >{/if}
    {#if problems.length > 0}<span class="p-tag p-tag--danger"
        >문제 {problems.length}</span
      >{/if}
  </div>

  {#if open}
    {#if titled}
      <label class="field"
        ><span class="p-label">{KIND_LABEL[node.kind]} 제목</span>
        <input
          class="p-input p-input--sm"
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
                  class="chip-select"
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
              class="p-textarea"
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
  /* one node: a row in the article tree, nested by a thin left rule */
  .node {
    min-width: 0;
    padding: 8px 0 8px 12px;
    border-left: 1px solid var(--rule);
  }
  :global(.tree) > .node {
    padding-left: 0;
    border-left: 0;
    border-bottom: 1px solid var(--rule);
  }
  .node.problem {
    border-left: 2px solid var(--danger-ink);
    padding-left: 11px;
  }
  .node-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    font-family: var(--font-sans);
  }
  .fold {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 36px;
    min-height: 36px;
    padding: 0;
    border: 1px solid var(--rule);
    background: transparent;
    color: var(--ink);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    cursor: pointer;
  }
  .label {
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--ink);
  }
  .node[data-kind="chapter"] > .node-head .label {
    font-size: 1.0625rem;
  }
  .title-preview {
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    color: var(--ink-2);
  }
  .field {
    display: block;
    max-width: 28rem;
    margin: 8px 0;
  }
  .text {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 6px;
    margin: 8px 0;
  }
  .text textarea {
    flex: 1 1 12rem;
    min-width: 0;
    width: 100%;
    font-family: var(--font-serif);
  }
  .ref-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 36px;
    padding: 0 4px 0 8px;
    border: 1px solid var(--accent);
    color: var(--accent);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    white-space: nowrap;
  }
  .ref-chip.bad {
    border-color: var(--danger-ink);
    color: var(--danger-ink);
  }
  .chip-select {
    min-height: 28px;
    padding: 0 4px;
    border: 1px solid var(--rule-control);
    border-radius: 0;
    background: var(--paper-raised);
    color: var(--ink);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
  }
  .chip-x {
    min-width: 28px;
    min-height: 28px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font-size: 1rem;
    cursor: pointer;
  }
  .problems {
    margin: 4px 0;
    padding-left: 18px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--danger-ink);
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 6px 0;
  }
  .tools button {
    display: inline-flex;
    align-items: center;
    min-height: 32px;
    padding: 0 8px;
    border: 1px solid var(--rule);
    background: transparent;
    color: var(--ink-2);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    cursor: pointer;
  }
  .tools button:hover:not(:disabled) {
    border-color: var(--accent);
    color: var(--accent);
  }
  .tools button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .tools .danger {
    border-color: var(--danger-rule);
    color: var(--danger-ink);
  }
  @media (pointer: coarse) {
    .tools button {
      min-height: var(--touch);
    }
    .fold {
      min-width: var(--touch);
      min-height: var(--touch);
    }
  }
  .children {
    margin-left: 4px;
  }
</style>
