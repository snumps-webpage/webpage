<script lang="ts">
  import { enhance } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import {
    CHARTER_LIMITS as L,
    diffDocuments,
    documentRefProblems,
    externalTargets,
    indexDocument,
    refLabel,
    resolveSegments,
    type CharterNode,
    type ExternalTarget,
    type NodeKind,
    type RefStyle,
    type Segment,
  } from "$lib/domain/charter";
  import {
    AMENDMENT_KIND_LABEL,
    AMENDMENT_PROPOSER_LABEL,
    AMENDMENT_STATUS_LABEL,
    KIND_LABEL,
    addChild,
    addSiblingAfter,
    addTop,
    draftContexts,
    findNode,
    indentNode,
    insertRef,
    moveNode,
    outdentNode,
    problemsByNode,
    refSegmentFor,
    refTargets,
    removeNode,
    setText,
    setTitle,
    topKinds,
    type RefTarget,
  } from "$lib/domain/charter-editor";
  import { adminActionErrorMessage } from "$lib/domain/admin-dashboard";
  import NodeEditor from "./NodeEditor.svelte";
  import PreviewNode from "./PreviewNode.svelte";
  import type { Area, EditorApi } from "./editor";

  let { data } = $props();

  type Draft = (typeof data.drafts)[number];
  const isDraft = $derived(data.amendment.status === "draft");

  // ---- 편집 상태 (저장 전까지 화면에만 있다) ------------------------------------
  // svelte-ignore state_referenced_locally
  let drafts = $state.raw<Draft[]>(structuredClone(data.drafts));
  // svelte-ignore state_referenced_locally
  let version = $state(data.version);
  // svelte-ignore state_referenced_locally
  let meta = $state({
    title: data.amendment.title,
    kind: data.amendment.kind as string,
    reason: data.amendment.reason ?? "",
    proposedBy: (data.amendment.proposedBy ?? "") as string,
    proposedAt: data.amendment.proposedAt ?? "",
    resolvedAt: data.amendment.resolvedAt ?? "",
  });
  let dirty = $state(false);
  let history = $state.raw<Draft[][]>([]);
  let active = $state(0);
  let view = $state<"edit" | "preview" | "diff">("edit");
  let opened = $state.raw(new Set<string>());
  let pickerOpenFor = $state<string | null>(null);
  let caretAt: { id: string; piece: number; caret: number } | null = null;

  let saving = $state(false);
  let saveMessage = $state<{ kind: "ok" | "error"; text: string } | null>(null);
  let saveIssues = $state<Record<string, string>>({});
  let conflictVersion = $state<string | null>(null);

  const draft = $derived(drafts[active]);

  // ---- 계산: 번호·참조·문제·대비표 ----------------------------------------------
  const contexts = $derived(
    draftContexts(
      drafts.map((d) => ({
        documentId: d.documentId,
        newTitle: d.isNew ? d.title : null,
        body: d.body,
        addendum: d.addendum,
      })),
      data.latest,
    ),
  );
  const ctx = $derived(contexts[active]);
  const index = $derived(indexDocument(ctx.body, ctx.addenda));
  const refCtx = $derived({ local: index, external: ctx.external });
  const shape = $derived(problemsByNode(draft.body, draft.addendum));
  const refProblems = $derived(
    contexts.map((c) => documentRefProblems(c.body, c.addenda, c.external)),
  );
  // 계산용 Map·Set은 새로 만들어 통째로 바꾸는 값($derived·$state.raw)이라
  // 반응형 프록시(SvelteMap/SvelteSet)가 필요 없다.
  const refProblemsHere = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const m = new Map<string, string[]>();
    for (const p of refProblems[active]) {
      const list = m.get(p.nodeId) ?? [];
      list.push(
        p.problem === "missing"
          ? "없는 조문을 가리키는 참조가 있습니다."
          : "참조 표기가 대상에 맞지 않습니다.",
      );
      m.set(p.nodeId, list);
    }
    return m;
  });
  const totalProblems = $derived(
    refProblems.reduce((n, list) => n + list.length, 0) +
      drafts.reduce((n, d) => {
        const s = problemsByNode(d.body, d.addendum);
        return (
          n +
          s.general.length +
          [...s.byNode.values()].reduce((k, l) => k + l.length, 0)
        );
      }, 0),
  );
  const targets = $derived(refTargets(ctx));

  const externalBefore = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const m = new Map<string, ExternalTarget>();
    for (const d of data.latest)
      if (d.documentId !== draft.documentId)
        for (const [k, t] of externalTargets(
          d.documentId,
          d.title,
          d.body,
          d.addenda,
        ))
          m.set(k, t);
    return m;
  });
  const diffRows = $derived(
    diffDocuments(
      { body: draft.base?.body ?? [], addenda: draft.base?.addenda ?? [] },
      { body: ctx.body, addenda: ctx.addenda },
      { before: externalBefore, after: ctx.external },
    ).filter((r) => r.changed),
  );
  const changedIds = $derived(
    new Map(
      diffRows.map((r) => [
        r.id,
        r.status === "added" ? ("added" as const) : ("changed" as const),
      ]),
    ),
  );

  // ---- 조작 -----------------------------------------------------------------------
  function commit(area: Area, next: CharterNode[] | null) {
    if (!next) return;
    history = [...history.slice(-49), drafts];
    drafts = drafts.map((d, i) => (i === active ? { ...d, [area]: next } : d));
    dirty = true;
    saveMessage = null;
  }
  const treeOf = (area: Area) =>
    area === "body" ? draft.body : draft.addendum;
  function undo() {
    const prev = history[history.length - 1];
    if (!prev) return;
    history = history.slice(0, -1);
    drafts = prev;
    dirty = true;
  }
  function open(id: string) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Set(opened);
    next.add(id);
    // 새 노드가 든 장·조도 펼친다
    let info = index.get(id);
    while (info?.parentId) {
      next.add(info.parentId);
      info = index.get(info.parentId);
    }
    opened = next;
  }

  function makeApi(area: Area): EditorApi {
    return {
      area,
      labelOf: (id) => {
        const info = index.get(id);
        if (!info) return "?";
        return info.kind === "article" && info.addendumBlock !== null
          ? `부칙 ${info.label}`
          : info.label;
      },
      resolve: (text) => resolveSegments(text, refCtx),
      problemsOf: (id) => [
        ...(shape.byNode.get(id) ?? []),
        ...(refProblemsHere.get(id) ?? []),
      ],
      changed: (id) => (area === "body" ? (changedIds.get(id) ?? null) : null),
      isOpen: (id) => opened.has(id),
      toggle: (id) => {
        // eslint-disable-next-line svelte/prefer-svelte-reactivity
        const next = new Set(opened);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        opened = next;
      },
      move: (id, dir) => commit(area, moveNode(treeOf(area), id, dir)),
      indent: (id) => commit(area, indentNode(treeOf(area), id)),
      outdent: (id) => commit(area, outdentNode(treeOf(area), id)),
      addChild: (id, kind) => {
        const out = addChild(treeOf(area), id, kind);
        if (!out) return;
        commit(area, out.tree);
        open(id);
        open(out.id);
      },
      addSibling: (id) => {
        const out = addSiblingAfter(treeOf(area), id);
        if (!out) return;
        commit(area, out.tree);
        open(out.id);
      },
      remove: (id) => commit(area, removeNode(treeOf(area), id)),
      setTitle: (id, title) => commit(area, setTitle(treeOf(area), id, title)),
      setText: (id, text) => commit(area, setText(treeOf(area), id, text)),
      rememberCaret: (id, piece, caret) => (caretAt = { id, piece, caret }),
      get pickerOpenFor() {
        return pickerOpenFor;
      },
      openPicker: (id) => (pickerOpenFor = id),
      get targets() {
        return targets;
      },
      insertRef: (id, target, style) => {
        const node = findNode(treeOf(area), id);
        if (!node) return;
        const at =
          caretAt?.id === id
            ? { piece: caretAt.piece, caret: caretAt.caret }
            : undefined;
        commit(
          area,
          setText(
            treeOf(area),
            id,
            insertRef(node.text, refSegmentFor(target, style), at),
          ),
        );
        caretAt = null;
      },
      styleLabel: (target: RefTarget, style: RefStyle | null) => {
        if (style === null) return target.label;
        const info = index.get(target.id);
        return (info && refLabel(info, style)) ?? target.label;
      },
    };
  }
  const bodyApi = makeApi("body");
  const addendumApi = makeApi("addendum");

  function addTopNode(area: Area, kind: NodeKind) {
    const out = addTop(treeOf(area), kind, area);
    if (!out) return;
    commit(area, out.tree);
    open(out.id);
  }

  function setDocMeta(patch: Partial<Pick<Draft, "title" | "basisNodeId">>) {
    drafts = drafts.map((d, i) => (i === active ? { ...d, ...patch } : d));
    dirty = true;
  }

  const payload = $derived(
    JSON.stringify(
      drafts.map((d) => ({
        documentId: d.documentId,
        body: d.body,
        addendum: d.addendum,
        newDocument: d.isNew
          ? { title: d.title.trim(), basisNodeId: d.basisNodeId }
          : null,
      })),
    ),
  );

  const charterArticles = $derived.by(() => {
    const charter = data.latest.find((d) => d.documentId === "charter");
    if (!charter) return [];
    return [...indexDocument(charter.body).values()]
      .filter((i) => i.kind === "article")
      .map((i) => ({ id: i.node.id, label: `${i.label}(${i.node.title})` }));
  });

  // ---- 저장 -----------------------------------------------------------------------
  type Result = {
    type: string;
    data?: Record<string, unknown>;
  };
  function handleSave(result: Result) {
    saving = false;
    const d = (result.data ?? {}) as Record<string, unknown>;
    if (result.type === "success") {
      version = String(d.version);
      dirty = false;
      conflictVersion = null;
      saveIssues = {};
      saveMessage = { kind: "ok", text: "저장했습니다." };
      return;
    }
    saveIssues = (d.issues as Record<string, string>) ?? {};
    conflictVersion = d.conflict ? String(d.currentVersion) : null;
    saveMessage = {
      kind: "error",
      text: d.issues
        ? "저장하지 못했습니다. 표시한 칸을 고쳐 주세요."
        : adminActionErrorMessage(
            d as { error?: string; message?: string },
            "저장하지 못했습니다.",
          ),
    };
  }

  // ---- 공포 -----------------------------------------------------------------------
  // svelte-ignore state_referenced_locally
  let effectiveAt = $state(data.today);
  let sendMail = $state(false);
  let confirming = $state(false);
  let promulgating = $state(false);
  let promulgateMessage = $state<{ kind: "ok" | "error"; text: string } | null>(
    null,
  );
  const MAIL_TEXT: Record<string, string> = {
    off: "메일은 보내지 않았습니다.",
    sent: "수신 동의한 전체 회원에게 공포 메일을 보냈습니다.",
    partial:
      "공포 메일이 일부에게만 갔습니다. 다시 보내면 중복될 수 있으니 자동 메일 기록을 확인하세요.",
    failed:
      "공포는 됐지만 메일을 보내지 못했습니다. 자동 메일 설정을 확인하고 필요하면 메일 업로드로 따로 알리세요.",
  };

  // ---- 기록 채우기 ----------------------------------------------------------------
  let fillMessage = $state<{ kind: "ok" | "error"; text: string } | null>(null);
  let fillIssues = $state<Record<string, string>>({});
  const FILL_LABEL: Record<string, string> = {
    title: "개정명",
    reason: "개정 이유",
    proposedBy: "발의 기구",
    proposedAt: "발의일",
    resolvedAt: "의결일",
    promulgatedAt: "공포일",
    effectiveAt: "시행일",
  };

  const daysLeft = $derived(
    data.announceBy
      ? Math.round(
          (Date.parse(`${data.announceBy}T00:00:00Z`) -
            Date.parse(`${data.today}T00:00:00Z`)) /
            86_400_000,
        )
      : null,
  );
  const textOf = (text: readonly Segment[]) =>
    resolveSegments(text, refCtx)
      .map((p) => p.text)
      .join("");
</script>

<svelte:head
  ><title>{data.amendment.title} · 회칙 개정 · SNUMPS 관리자</title
  ></svelte:head
>
<article class="charter-editor">
  <PageHead
    title={data.amendment.title}
    meta="회칙 개정 · {AMENDMENT_STATUS_LABEL[data.amendment.status]}"
  />
  <p class="crumbs">
    <a href="/admin/charter">← 개정안 목록</a>
    <span
      class="status p-tag"
      class:p-tag--accent={data.amendment.status === "draft"}
      class:p-tag--muted={data.amendment.status === "withdrawn"}
      data-status={data.amendment.status}
      >{AMENDMENT_STATUS_LABEL[data.amendment.status]}</span
    >
    <span class="p-tag">{AMENDMENT_KIND_LABEL[data.amendment.kind]}</span>
    {#if data.amendment.status === "promulgated"}
      <a href="/about/charter/amendments/{data.amendment.id}">공개 공포문</a>
    {/if}
  </p>

  <div class="p-sections body">
    {#if !isDraft}
      <!-- 공포·철회된 개정안: 기록만 -->
      <div class="record-block">
        <dl class="record p-dl">
          <dt>개정 이유</dt>
          <dd>{data.amendment.reason ?? "—"}</dd>
          <dt>발의</dt>
          <dd>
            {data.amendment.proposedBy
              ? AMENDMENT_PROPOSER_LABEL[data.amendment.proposedBy]
              : "—"} ·
            <span class="p-mono">{data.amendment.proposedAt ?? "—"}</span>
          </dd>
          <dt>의결일</dt>
          <dd class="p-mono">{data.amendment.resolvedAt ?? "—"}</dd>
          {#if data.amendment.status === "promulgated"}
            <dt>공포</dt>
            <dd>
              <span class="p-mono">{data.amendment.promulgatedAt ?? "—"}</span>
              {#if data.amendment.promulgatedBy}({data.amendment
                  .promulgatedBy}){/if}
            </dd>
            <dt>시행일</dt>
            <dd class="p-mono">{data.amendment.effectiveAt ?? "—"}</dd>
          {:else}
            <dt>철회</dt>
            <dd class="p-mono">
              {data.amendment.withdrawnAt?.slice(0, 10) ?? "—"}
            </dd>
          {/if}
        </dl>
        {#if promulgateMessage}
          <p
            class="notice {promulgateMessage.kind} p-status"
            class:p-status--success={promulgateMessage.kind === "ok"}
            class:p-status--error={promulgateMessage.kind === "error"}
            role="status"
          >
            {promulgateMessage.text}
          </p>
        {/if}
      </div>

      {#if data.fillable.fields.length > 0 || data.fillable.editions.length > 0}
        <section class="panel" aria-labelledby="fill-title">
          <div class="p-section-head">
            <SectionHeading id="fill-title">기록 채우기</SectionHeading>
          </div>
          <p class="help">
            이관한 기록에서 비어 있는 칸만 채울 수 있습니다. 한 번 채운 값은
            바꿀 수 없으니 확인한 값만 넣으세요. 비워 둔 칸은 그대로 남습니다.
          </p>
          {#if fillMessage}
            <p
              class="notice {fillMessage.kind} p-status"
              class:p-status--success={fillMessage.kind === "ok"}
              class:p-status--error={fillMessage.kind === "error"}
              role={fillMessage.kind === "error" ? "alert" : "status"}
            >
              {fillMessage.text}
            </p>
          {/if}
          <form
            method="POST"
            action="?/fill"
            class="p-form-grid"
            use:enhance={() =>
              async ({ result, update }) => {
                const d = (
                  result.type === "success" || result.type === "failure"
                    ? result.data
                    : {}
                ) as Record<string, unknown>;
                if (result.type === "success") {
                  fillIssues = {};
                  fillMessage = { kind: "ok", text: "기록을 채웠습니다." };
                  await update({ reset: true });
                } else {
                  fillIssues = (d?.issues as Record<string, string>) ?? {};
                  fillMessage = {
                    kind: "error",
                    text: adminActionErrorMessage(
                      d as { error?: string; message?: string },
                      "채우지 못했습니다.",
                    ),
                  };
                }
              }}
          >
            {#each data.fillable.fields as f (f)}
              <label
                class="p-control"
                class:p-span-all={f === "reason" || f === "title"}
                ><span class="p-label">{FILL_LABEL[f]}</span>
                {#if f === "reason"}
                  <textarea
                    class="p-textarea"
                    name="reason"
                    rows="3"
                    maxlength={L.amendmentReason}></textarea>
                {:else if f === "proposedBy"}
                  <select class="p-select" name="proposedBy">
                    <option value="">모름(비워 둠)</option>
                    {#each Object.entries(AMENDMENT_PROPOSER_LABEL) as [k, label] (k)}
                      <option value={k}>{label}</option>
                    {/each}
                  </select>
                {:else if f === "title"}
                  <input
                    class="p-input"
                    name="title"
                    maxlength={L.amendmentTitle}
                    placeholder="지금: {data.amendment.title}"
                  />
                {:else}
                  <input class="p-input" type="date" name={f} />
                {/if}
                {#if fillIssues[f]}<small class="p-error">{fillIssues[f]}</small
                  >{/if}
              </label>
            {/each}
            {#each data.fillable.editions as e (e.id)}
              {#each e.fields as f (f)}
                <label class="p-control"
                  ><span class="p-label">이전 판({e.id}) {FILL_LABEL[f]}</span>
                  <input
                    class="p-input"
                    type="date"
                    name="edition.{e.id}.{f}"
                  />
                  {#if fillIssues[`edition.${e.id}.${f}`]}<small class="p-error"
                      >{fillIssues[`edition.${e.id}.${f}`]}</small
                    >{/if}
                </label>
              {/each}
            {/each}
            {#if fillIssues._form}<p class="p-error p-span-all">
                {fillIssues._form}
              </p>{/if}
            <div class="p-span-all p-actions p-actions--start">
              <button class="p-btn p-btn--primary" type="submit">채우기</button>
            </div>
          </form>
        </section>
      {/if}
    {/if}

    {#if drafts.length > 0}
      <section class="docs" aria-labelledby="docs-title">
        <div class="p-section-head">
          <SectionHeading id="docs-title" number={isDraft ? "§1" : ""}
            >{isDraft ? "초안 본문" : "개정 내용"}</SectionHeading
          >
        </div>
        {#if drafts.length > 1}
          <div class="doc-tabs tabs" role="tablist" aria-label="문서">
            {#each drafts as d, i (d.documentId)}
              <button
                type="button"
                role="tab"
                aria-selected={active === i}
                onclick={() => {
                  active = i;
                  pickerOpenFor = null;
                }}
                >{d.title || "(새 세칙)"}{#if refProblems[i].length}
                  ⚠{/if}</button
              >
            {/each}
          </div>
        {/if}
        <div class="view-tabs tabs" role="tablist" aria-label="보기">
          {#if isDraft}
            <button
              type="button"
              role="tab"
              aria-selected={view === "edit"}
              onclick={() => (view = "edit")}>편집</button
            >
          {/if}
          <button
            type="button"
            role="tab"
            aria-selected={view === "preview" || (!isDraft && view === "edit")}
            onclick={() => (view = "preview")}>미리보기</button
          >
          <button
            type="button"
            role="tab"
            aria-selected={view === "diff"}
            onclick={() => (view = "diff")}
            >신구조문대비표 ({diffRows.length})</button
          >
        </div>

        {#if isDraft && view === "edit"}
          {#if draft.isNew}
            <div class="p-form-grid doc-meta">
              <label class="p-control"
                ><span class="p-label">새 세칙 이름</span>
                <input
                  class="p-input"
                  value={draft.title}
                  maxlength={L.documentTitle}
                  oninput={(e) => setDocMeta({ title: e.currentTarget.value })}
                /></label
              >
              <label class="p-control"
                ><span class="p-label">근거 조문 (회칙)</span>
                <select
                  class="p-select"
                  value={draft.basisNodeId ?? ""}
                  onchange={(e) =>
                    setDocMeta({ basisNodeId: e.currentTarget.value || null })}
                >
                  <option value="">없음</option>
                  {#each charterArticles as a (a.id)}
                    <option value={a.id}>{a.label}</option>
                  {/each}
                </select></label
              >
            </div>
          {/if}
          {#if shape.general.length > 0}
            <ul class="problems">
              {#each shape.general as p, i (i)}<li>{p}</li>{/each}
            </ul>
          {/if}
          <div class="tree">
            {#each draft.body as node, i (node.id)}
              <NodeEditor
                {node}
                siblings={draft.body}
                index={i}
                parent={null}
                parentSiblings={null}
                editor={bodyApi}
              />
            {/each}
            <div class="add-top">
              {#each topKinds(draft.body, "body") as k (k)}
                <button
                  type="button"
                  class="p-btn p-btn--sm"
                  onclick={() => addTopNode("body", k)}
                  >+ 맨 끝에 {KIND_LABEL[k]}</button
                >
              {/each}
            </div>
          </div>
          <SectionHeading level={3} size="sm">이 개정의 부칙</SectionHeading>
          <p class="help">
            부칙은 이 개정안의 묶음으로 판에 쌓입니다(묶음마다 제1조부터).
          </p>
          <div class="tree">
            {#each draft.addendum as node, i (node.id)}
              <NodeEditor
                {node}
                siblings={draft.addendum}
                index={i}
                parent={null}
                parentSiblings={null}
                editor={addendumApi}
              />
            {/each}
            <div class="add-top">
              <button
                type="button"
                class="p-btn p-btn--sm"
                onclick={() => addTopNode("addendum", "article")}
                >+ 부칙 조</button
              >
            </div>
          </div>
        {:else if view === "diff"}
          {#if !draft.base}
            <p class="help">새로 만드는 세칙이라 모든 조문이 신설입니다.</p>
          {/if}
          {#if diffRows.length === 0}
            <p class="p-empty">개정 전과 다른 조문이 없습니다.</p>
          {:else}
            <div class="diff-wrap">
              <p class="diff-caption p-meta">
                <span>표 1</span> · 신구조문대비표
              </p>
              <div class="diff" role="table" aria-label="신구조문대비표">
                <div class="diff-row head" role="row">
                  <div role="columnheader">현행</div>
                  <div role="columnheader">개정</div>
                </div>
                {#each diffRows as r (r.id)}
                  <div class="diff-row" role="row" data-status={r.status}>
                    <div role="cell" class="old">
                      {#if r.old}
                        <strong>{r.old.citation}</strong>{#if r.old.title}({r
                            .old.title}){/if}
                        {r.old.text}
                      {:else}<em>(신설)</em>{/if}
                    </div>
                    <div role="cell" class="new">
                      {#if r.new}
                        <strong>{r.new.citation}</strong>{#if r.new.title}({r
                            .new.title}){/if}
                        {r.new.text}
                        {#if r.moved}<span class="p-tag p-tag--accent"
                            >이동</span
                          >{/if}
                        {#if r.renumbered}<span class="p-tag p-tag--accent"
                            >번호 변경</span
                          >{/if}
                      {:else}<em>(삭제)</em>{/if}
                    </div>
                  </div>
                {/each}
              </div>
            </div>
          {/if}
          {#if draft.addendum.length > 0}
            <SectionHeading level={3} size="sm">부칙</SectionHeading>
            {#each draft.addendum as n (n.id)}
              <p class="addendum-line">
                <strong>부칙 {index.get(n.id)?.label}({n.title})</strong>
                {textOf(n.text)}
              </p>
            {/each}
          {/if}
        {:else}
          <div class="preview">
            {#each draft.body as node (node.id)}
              <PreviewNode
                {node}
                labelOf={bodyApi.labelOf}
                resolve={bodyApi.resolve}
              />
            {/each}
            {#if draft.addendum.length > 0}
              <h3 class="addenda-title">부칙</h3>
              {#each draft.addendum as node (node.id)}
                <PreviewNode
                  {node}
                  labelOf={(id) => index.get(id)?.label ?? "?"}
                  resolve={bodyApi.resolve}
                />
              {/each}
            {/if}
          </div>
        {/if}
      </section>
    {/if}

    {#if isDraft}
      <form
        method="POST"
        action="?/save"
        class="save-form"
        use:enhance={() => {
          saving = true;
          return async ({ result }) => handleSave(result as unknown as Result);
        }}
      >
        <section class="panel" aria-labelledby="meta-title">
          <div class="p-section-head">
            <SectionHeading id="meta-title" number="§2"
              >개정안 정보</SectionHeading
            >
          </div>
          <div class="p-form-grid">
            <label class="p-control p-span-all"
              ><span class="p-label">개정명</span>
              <input
                class="p-input"
                name="title"
                bind:value={meta.title}
                oninput={() => (dirty = true)}
                maxlength={L.amendmentTitle}
                required
              />{#if saveIssues.title}<small class="p-error"
                  >{saveIssues.title}</small
                >{/if}</label
            >
            <label class="p-control"
              ><span class="p-label">종류</span>
              <select
                class="p-select"
                name="kind"
                bind:value={meta.kind}
                onchange={() => (dirty = true)}
              >
                {#each Object.entries(AMENDMENT_KIND_LABEL) as [k, label] (k)}
                  <option value={k}>{label}</option>
                {/each}
              </select></label
            >
            <label class="p-control"
              ><span class="p-label">발의 기구</span>
              <select
                class="p-select"
                name="proposedBy"
                bind:value={meta.proposedBy}
                onchange={() => (dirty = true)}
              >
                <option value="">모름</option>
                {#each Object.entries(AMENDMENT_PROPOSER_LABEL) as [k, label] (k)}
                  <option value={k}>{label}</option>
                {/each}
              </select></label
            >
            <label class="p-control"
              ><span class="p-label">발의일</span>
              <input
                class="p-input"
                type="date"
                name="proposedAt"
                bind:value={meta.proposedAt}
                oninput={() => (dirty = true)}
              />{#if saveIssues.proposedAt}<small class="p-error"
                  >{saveIssues.proposedAt}</small
                >{/if}</label
            >
            <label class="p-control"
              ><span class="p-label">의결일</span>
              <input
                class="p-input"
                type="date"
                name="resolvedAt"
                bind:value={meta.resolvedAt}
                oninput={() => (dirty = true)}
              />{#if saveIssues.resolvedAt}<small class="p-error"
                  >{saveIssues.resolvedAt}</small
                >{/if}</label
            >
            <label class="p-control p-span-all"
              ><span class="p-label">개정 이유 (공포문에 실립니다)</span>
              <textarea
                class="p-textarea"
                name="reason"
                rows="3"
                maxlength={L.amendmentReason}
                bind:value={meta.reason}
                oninput={() => (dirty = true)}
              ></textarea>{#if saveIssues.reason}<small class="p-error"
                  >{saveIssues.reason}</small
                >{/if}</label
            >
          </div>
          {#if daysLeft !== null}
            <p class="help">
              제29조 ①: 의결 후 3일 이내 공표 — 기한 <span class="p-mono"
                >{data.announceBy}</span
              >
              ({daysLeft >= 0 ? `${daysLeft}일 남음` : `${-daysLeft}일 지남`})
            </p>
          {/if}
        </section>
        <input type="hidden" name="drafts" value={payload} />
        <input type="hidden" name="version" value={version} />
        <div class="save-bar">
          <span class="state" aria-live="polite"
            >{dirty
              ? "저장하지 않은 변경 있음"
              : "저장됨"}{#if totalProblems > 0}
              · 문제 {totalProblems}곳{/if}</span
          >
          <button
            type="button"
            class="p-btn p-btn--sm"
            disabled={history.length === 0}
            onclick={undo}>되돌리기</button
          >
          <button
            class="p-btn p-btn--sm p-btn--primary"
            type="submit"
            disabled={saving || !dirty}>{saving ? "저장 중…" : "저장"}</button
          >
        </div>
        {#if saveMessage}
          <p
            class="notice {saveMessage.kind} p-status"
            class:p-status--success={saveMessage.kind === "ok"}
            class:p-status--error={saveMessage.kind === "error"}
            role={saveMessage.kind === "error" ? "alert" : "status"}
          >
            {saveMessage.text}
            {#if saveIssues.drafts}<br />{saveIssues.drafts}{/if}
          </p>
        {/if}
        {#if conflictVersion}
          <div class="notice error conflict p-confirm" role="alert">
            <p>
              다른 관리자가 저장한 내용과 화면의 편집 중 하나를 골라야 합니다.
              새로고침하면 화면의 편집은 사라집니다.
            </p>
            <div class="p-actions p-actions--start">
              <button
                type="submit"
                class="p-btn p-btn--sm p-btn--danger"
                onclick={() => (version = conflictVersion!)}
                >내 편집으로 덮어쓰기</button
              >
              <a
                class="p-btn p-btn--sm"
                href="/admin/charter/amendments/{data.amendment.id}"
                data-sveltekit-reload>저장된 초안 다시 불러오기</a
              >
            </div>
          </div>
        {/if}
      </form>

      <section class="panel promulgate" aria-labelledby="promulgate-title">
        <div class="p-section-head">
          <SectionHeading id="promulgate-title" number="§3">공포</SectionHeading
          >
        </div>
        {#if promulgateMessage}
          <p
            class="notice {promulgateMessage.kind} p-status"
            class:p-status--success={promulgateMessage.kind === "ok"}
            class:p-status--error={promulgateMessage.kind === "error"}
            role={promulgateMessage.kind === "error" ? "alert" : "status"}
          >
            {promulgateMessage.text}
          </p>
        {/if}
        {#if !data.authority.allowed}
          <p class="help">
            공포는 이번 학기 "회장" 직책을 가진 관리자만 할 수 있습니다(제28조
            ②, 제29조 ①). 회장에게 이 화면에서 공포해 달라고 요청하세요.
          </p>
        {:else if dirty}
          <p class="help">
            저장하지 않은 변경이 있습니다. 저장한 뒤 공포하세요.
          </p>
        {:else if totalProblems > 0}
          <p class="help">
            어긋난 참조나 본문 모양 문제 {totalProblems}곳을 고친 뒤 공포할 수
            있습니다.
          </p>
        {:else}
          <form
            method="POST"
            action="?/promulgate"
            class="p-form-grid"
            use:enhance={() => {
              promulgating = true;
              return async ({ result }) => {
                promulgating = false;
                confirming = false;
                const d = (
                  result.type === "success" || result.type === "failure"
                    ? result.data
                    : {}
                ) as Record<string, unknown>;
                if (result.type === "success") {
                  promulgateMessage = {
                    kind:
                      d.mail === "failed" || d.mail === "partial"
                        ? "error"
                        : "ok",
                    text: `공포했습니다(공포일 ${d.promulgatedAt}, 시행일 ${d.effectiveAt}). ${MAIL_TEXT[String(d.mail)] ?? ""}`,
                  };
                  await invalidateAll();
                } else {
                  const issues = d?.issues as
                    Record<string, string> | undefined;
                  promulgateMessage = {
                    kind: "error",
                    text:
                      issues?.effectiveAt ??
                      issues?._form ??
                      adminActionErrorMessage(
                        d as { error?: string; message?: string },
                        "공포하지 못했습니다.",
                      ),
                  };
                }
              };
            }}
          >
            <label class="p-control"
              ><span class="p-label">공포일</span>
              <input
                class="p-input"
                type="date"
                value={data.today}
                disabled
              /></label
            >
            <label class="p-control"
              ><span class="p-label">시행일</span>
              <input
                class="p-input"
                type="date"
                name="effectiveAt"
                min={data.today}
                bind:value={effectiveAt}
              /></label
            >
            <label class="p-check p-span-all"
              ><input type="checkbox" name="sendMail" bind:checked={sendMail} />
              전체 회원에게 메일 보내기 (수신 동의한 회원에게 공포문 링크를 보냅니다)</label
            >
            <input type="hidden" name="version" value={version} />
            {#if !confirming}
              <div class="p-span-all p-actions p-actions--start">
                <button
                  type="button"
                  class="p-btn p-btn--primary"
                  disabled={!effectiveAt || effectiveAt < data.today}
                  onclick={() => (confirming = true)}>공포하기…</button
                >
              </div>
            {:else}
              <div
                class="p-span-all confirm p-confirm"
                role="alertdialog"
                aria-label="공포 확인"
              >
                <p>
                  <strong>{meta.title}</strong>을(를) 공포일 {data.today},
                  시행일
                  {effectiveAt}로 공포합니다. 공포한 판은 고칠 수 없고 공개
                  화면에 바로 게시됩니다. 메일: {sendMail
                    ? "수신 동의한 전체 회원에게 보냄"
                    : "보내지 않음"}.
                </p>
                <input type="hidden" name="confirmed" value="yes" />
                <div class="p-actions p-actions--start">
                  <button
                    type="submit"
                    class="p-btn p-btn--primary"
                    disabled={promulgating}
                    >{promulgating ? "공포 중…" : "공포 확정"}</button
                  >
                  <button
                    type="button"
                    class="p-btn"
                    onclick={() => (confirming = false)}>취소</button
                  >
                </div>
              </div>
            {/if}
          </form>
        {/if}
      </section>

      <section class="panel" aria-labelledby="withdraw-title">
        <div class="p-section-head">
          <SectionHeading id="withdraw-title" number="§4">철회</SectionHeading>
        </div>
        <form method="POST" action="?/withdraw" use:enhance class="withdraw">
          <p class="help">
            철회한 초안은 다시 열 수 없습니다(새 개정안을 만드세요).
          </p>
          <button class="p-btn p-btn--sm p-btn--danger" type="submit"
            >초안 철회</button
          >
        </form>
      </section>
    {/if}
  </div>
</article>

<style>
  .charter-editor {
    min-width: 0;
  }
  .crumbs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    margin: 0;
    padding-block: 12px;
    border-bottom: 1px solid var(--rule);
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .body {
    padding-top: 28px;
  }
  .help {
    margin: 0 0 12px;
    max-width: 44em;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--ink-3);
  }
  .notice {
    margin-top: 12px;
  }
  .record-block {
    display: grid;
    gap: 12px;
  }
  .record dd {
    white-space: pre-wrap;
  }
  .panel {
    min-width: 0;
  }
  .doc-meta {
    margin-bottom: 16px;
  }
  /* tabs: segmented, current one filled navy */
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 12px;
  }
  .tabs button {
    display: inline-flex;
    align-items: center;
    min-height: 40px;
    padding: 0 12px;
    border: 1px solid var(--rule);
    background: transparent;
    color: var(--ink);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    cursor: pointer;
  }
  .tabs button[aria-selected="true"] {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--paper);
  }
  .view-tabs {
    margin-bottom: 20px;
  }
  .tree {
    min-width: 0;
    border-top: 2px solid var(--rule-strong);
  }
  .tree + :global(h3) {
    margin-top: 28px;
  }
  .add-top {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 12px 0;
    border-top: 1px solid var(--rule);
  }
  .problems {
    margin: 0 0 12px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--danger-ink);
  }
  .save-form {
    display: grid;
    gap: 12px;
  }
  .save-bar {
    position: sticky;
    bottom: env(safe-area-inset-bottom, 0px);
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 0;
    border-top: 2px solid var(--rule-strong);
    background: var(--paper);
    font-family: var(--font-sans);
  }
  .save-bar .state {
    margin-right: auto;
    font-size: var(--text-sm);
    color: var(--ink-2);
  }
  .conflict {
    border-color: var(--danger-rule);
  }
  /* 신구조문대비표: booktabs, two columns, no vertical rule */
  .diff-wrap {
    container-type: inline-size;
  }
  .diff-caption {
    margin-bottom: 10px;
  }
  .diff {
    display: grid;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    line-height: 1.8;
  }
  .diff-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    column-gap: 24px;
    border-bottom: 1px solid var(--rule-row);
  }
  .diff-row:last-child {
    border-bottom: 0;
  }
  .diff-row > div {
    min-width: 0;
    padding: 11px 0;
    overflow-wrap: anywhere;
  }
  .diff-row.head {
    border-bottom: 1px solid var(--rule-strong);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
  }
  .diff-row.head > div {
    padding-block: 10px;
  }
  .diff-row[data-status="added"] .new,
  .diff-row[data-status="removed"] .old {
    background: var(--accent-wash);
  }
  .diff em {
    color: var(--meta);
  }
  .diff :global(.p-tag) {
    margin-left: 6px;
  }
  .addendum-line {
    margin: 8px 0 0;
    font-size: 0.9375rem;
    line-height: 1.8;
  }
  .preview {
    padding: 8px 0 16px;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
    font-family: var(--font-serif);
    font-size: var(--text-body);
    line-height: var(--leading-read);
  }
  .addenda-title {
    margin: 28px 0 8px;
    font-family: var(--font-serif);
    font-size: 1.125rem;
    text-align: center;
  }
  .withdraw {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
  }
  .withdraw .help {
    margin: 0;
  }
  @container (max-width: 559px) {
    .diff-row {
      grid-template-columns: minmax(0, 1fr);
    }
    .diff-row > div + div {
      padding-top: 0;
    }
    .diff-row.head {
      display: none;
    }
    .old::before,
    .new::before {
      margin-right: 6px;
      font-family: var(--font-sans);
      font-size: var(--text-xs);
      color: var(--meta);
    }
    .old::before {
      content: "현행";
    }
    .new::before {
      content: "개정";
    }
  }
  @media (max-width: 599px) {
    .body {
      padding-top: 20px;
    }
  }
</style>
