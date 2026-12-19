<script lang="ts">
  import { enhance } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import AdminSectionNav from "$lib/components/admin/AdminSectionNav.svelte";
  import { MANUSCRIPT } from "$lib/constants";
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
<article class="paper-document charter-editor">
  <ManuscriptHeader
    title={data.amendment.title}
    subtitle="Charter amendment"
    figure={MANUSCRIPT.FIGURES.ADMIN_CHARTER}
  />
  <AdminSectionNav />
  <p class="crumbs">
    <a href="/admin/charter">← 개정안 목록</a>
    <span class="status" data-status={data.amendment.status}
      >{AMENDMENT_STATUS_LABEL[data.amendment.status]}</span
    >
    <span>{AMENDMENT_KIND_LABEL[data.amendment.kind]}</span>
    {#if data.amendment.status === "promulgated"}
      <a href="/about/charter/amendments/{data.amendment.id}">공개 공포문</a>
    {/if}
  </p>

  {#if !isDraft}
    <!-- 공포·철회된 개정안: 기록만 -->
    <dl class="record">
      <dt>개정 이유</dt>
      <dd>{data.amendment.reason ?? "—"}</dd>
      <dt>발의</dt>
      <dd>
        {data.amendment.proposedBy
          ? AMENDMENT_PROPOSER_LABEL[data.amendment.proposedBy]
          : "—"} · {data.amendment.proposedAt ?? "—"}
      </dd>
      <dt>의결일</dt>
      <dd>{data.amendment.resolvedAt ?? "—"}</dd>
      {#if data.amendment.status === "promulgated"}
        <dt>공포</dt>
        <dd>
          {data.amendment.promulgatedAt ?? "—"}
          {#if data.amendment.promulgatedBy}({data.amendment
              .promulgatedBy}){/if}
        </dd>
        <dt>시행일</dt>
        <dd>{data.amendment.effectiveAt ?? "—"}</dd>
      {:else}
        <dt>철회</dt>
        <dd>{data.amendment.withdrawnAt?.slice(0, 10) ?? "—"}</dd>
      {/if}
    </dl>
    {#if promulgateMessage}
      <p class="notice {promulgateMessage.kind}" role="status">
        {promulgateMessage.text}
      </p>
    {/if}

    {#if data.fillable.fields.length > 0 || data.fillable.editions.length > 0}
      <section class="panel" aria-labelledby="fill-title">
        <h2 id="fill-title">기록 채우기</h2>
        <p class="help">
          이관한 기록에서 비어 있는 칸만 채울 수 있습니다. 한 번 채운 값은 바꿀
          수 없으니 확인한 값만 넣으세요. 비워 둔 칸은 그대로 남습니다.
        </p>
        {#if fillMessage}
          <p
            class="notice {fillMessage.kind}"
            role={fillMessage.kind === "error" ? "alert" : "status"}
          >
            {fillMessage.text}
          </p>
        {/if}
        <form
          method="POST"
          action="?/fill"
          class="grid"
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
            <label class:wide={f === "reason" || f === "title"}
              >{FILL_LABEL[f]}
              {#if f === "reason"}
                <textarea name="reason" rows="3" maxlength={L.amendmentReason}
                ></textarea>
              {:else if f === "proposedBy"}
                <select name="proposedBy">
                  <option value="">모름(비워 둠)</option>
                  {#each Object.entries(AMENDMENT_PROPOSER_LABEL) as [k, label] (k)}
                    <option value={k}>{label}</option>
                  {/each}
                </select>
              {:else if f === "title"}
                <input
                  name="title"
                  maxlength={L.amendmentTitle}
                  placeholder="지금: {data.amendment.title}"
                />
              {:else}
                <input type="date" name={f} />
              {/if}
              {#if fillIssues[f]}<small class="issue">{fillIssues[f]}</small
                >{/if}
            </label>
          {/each}
          {#each data.fillable.editions as e (e.id)}
            {#each e.fields as f (f)}
              <label
                >이전 판({e.id}) {FILL_LABEL[f]}
                <input type="date" name="edition.{e.id}.{f}" />
                {#if fillIssues[`edition.${e.id}.${f}`]}<small class="issue"
                    >{fillIssues[`edition.${e.id}.${f}`]}</small
                  >{/if}
              </label>
            {/each}
          {/each}
          {#if fillIssues._form}<p class="issue wide">
              {fillIssues._form}
            </p>{/if}
          <div class="wide">
            <button class="paper-btn primary" type="submit">채우기</button>
          </div>
        </form>
      </section>
    {/if}
  {/if}

  {#if drafts.length > 0}
    <section aria-labelledby="docs-title">
      <h2 id="docs-title">{isDraft ? "초안 본문" : "개정 내용"}</h2>
      {#if drafts.length > 1}
        <div class="doc-tabs" role="tablist" aria-label="문서">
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
      <div class="view-tabs" role="tablist" aria-label="보기">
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
          <div class="grid doc-meta">
            <label
              >새 세칙 이름 <input
                value={draft.title}
                maxlength={L.documentTitle}
                oninput={(e) => setDocMeta({ title: e.currentTarget.value })}
              /></label
            >
            <label
              >근거 조문 (회칙) <select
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
                class="paper-btn small"
                onclick={() => addTopNode("body", k)}
                >+ 맨 끝에 {KIND_LABEL[k]}</button
              >
            {/each}
          </div>
        </div>
        <h3>이 개정의 부칙</h3>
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
              class="paper-btn small"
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
          <p class="help">개정 전과 다른 조문이 없습니다.</p>
        {:else}
          <div class="diff" role="table" aria-label="신구조문대비표">
            <div class="diff-row head" role="row">
              <div role="columnheader">현행</div>
              <div role="columnheader">개정</div>
            </div>
            {#each diffRows as r (r.id)}
              <div class="diff-row" role="row" data-status={r.status}>
                <div role="cell" class="old">
                  {#if r.old}
                    <strong>{r.old.citation}</strong>{#if r.old.title}({r.old
                        .title}){/if}
                    {r.old.text}
                  {:else}<em>(신설)</em>{/if}
                </div>
                <div role="cell" class="new">
                  {#if r.new}
                    <strong>{r.new.citation}</strong>{#if r.new.title}({r.new
                        .title}){/if}
                    {r.new.text}
                    {#if r.moved}<span class="tag">이동</span>{/if}
                    {#if r.renumbered}<span class="tag">번호 변경</span>{/if}
                  {:else}<em>(삭제)</em>{/if}
                </div>
              </div>
            {/each}
          </div>
        {/if}
        {#if draft.addendum.length > 0}
          <h3>부칙</h3>
          {#each draft.addendum as n (n.id)}
            <p>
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
        <h2 id="meta-title">개정안 정보</h2>
        <div class="grid">
          <label class="wide"
            >개정명 <input
              name="title"
              bind:value={meta.title}
              oninput={() => (dirty = true)}
              maxlength={L.amendmentTitle}
              required
            />{#if saveIssues.title}<small class="issue"
                >{saveIssues.title}</small
              >{/if}</label
          >
          <label
            >종류 <select
              name="kind"
              bind:value={meta.kind}
              onchange={() => (dirty = true)}
            >
              {#each Object.entries(AMENDMENT_KIND_LABEL) as [k, label] (k)}
                <option value={k}>{label}</option>
              {/each}
            </select></label
          >
          <label
            >발의 기구 <select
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
          <label
            >발의일 <input
              type="date"
              name="proposedAt"
              bind:value={meta.proposedAt}
              oninput={() => (dirty = true)}
            />{#if saveIssues.proposedAt}<small class="issue"
                >{saveIssues.proposedAt}</small
              >{/if}</label
          >
          <label
            >의결일 <input
              type="date"
              name="resolvedAt"
              bind:value={meta.resolvedAt}
              oninput={() => (dirty = true)}
            />{#if saveIssues.resolvedAt}<small class="issue"
                >{saveIssues.resolvedAt}</small
              >{/if}</label
          >
          <label class="wide"
            >개정 이유 (공포문에 실립니다) <textarea
              name="reason"
              rows="3"
              maxlength={L.amendmentReason}
              bind:value={meta.reason}
              oninput={() => (dirty = true)}
            ></textarea>{#if saveIssues.reason}<small class="issue"
                >{saveIssues.reason}</small
              >{/if}</label
          >
        </div>
        {#if daysLeft !== null}
          <p class="help">
            제29조 ①: 의결 후 3일 이내 공표 — 기한 {data.announceBy}
            ({daysLeft >= 0 ? `${daysLeft}일 남음` : `${-daysLeft}일 지남`})
          </p>
        {/if}
      </section>
      <input type="hidden" name="drafts" value={payload} />
      <input type="hidden" name="version" value={version} />
      <div class="save-bar">
        <span class="state" aria-live="polite"
          >{dirty ? "저장하지 않은 변경 있음" : "저장됨"}{#if totalProblems > 0}
            · 문제 {totalProblems}곳{/if}</span
        >
        <button
          type="button"
          class="paper-btn small"
          disabled={history.length === 0}
          onclick={undo}>되돌리기</button
        >
        <button
          class="paper-btn small primary"
          type="submit"
          disabled={saving || !dirty}>{saving ? "저장 중…" : "저장"}</button
        >
      </div>
      {#if saveMessage}
        <p
          class="notice {saveMessage.kind}"
          role={saveMessage.kind === "error" ? "alert" : "status"}
        >
          {saveMessage.text}
          {#if saveIssues.drafts}<br />{saveIssues.drafts}{/if}
        </p>
      {/if}
      {#if conflictVersion}
        <div class="notice error conflict" role="alert">
          <p>
            다른 관리자가 저장한 내용과 화면의 편집 중 하나를 골라야 합니다.
            새로고침하면 화면의 편집은 사라집니다.
          </p>
          <button
            type="submit"
            class="paper-btn small danger"
            onclick={() => (version = conflictVersion!)}
            >내 편집으로 덮어쓰기</button
          >
          <a
            class="paper-btn small"
            href="/admin/charter/amendments/{data.amendment.id}"
            data-sveltekit-reload>저장된 초안 다시 불러오기</a
          >
        </div>
      {/if}
    </form>

    <section class="panel promulgate" aria-labelledby="promulgate-title">
      <h2 id="promulgate-title">공포</h2>
      {#if promulgateMessage}
        <p
          class="notice {promulgateMessage.kind}"
          role={promulgateMessage.kind === "error" ? "alert" : "status"}
        >
          {promulgateMessage.text}
        </p>
      {/if}
      {#if !data.authority.allowed}
        <p class="help">
          공포는 이번 학기 "회장" 직책을 가진 관리자만 할 수 있습니다(제28조 ②,
          제29조 ①). 회장에게 이 화면에서 공포해 달라고 요청하세요.
        </p>
      {:else if dirty}
        <p class="help">저장하지 않은 변경이 있습니다. 저장한 뒤 공포하세요.</p>
      {:else if totalProblems > 0}
        <p class="help">
          어긋난 참조나 본문 모양 문제 {totalProblems}곳을 고친 뒤 공포할 수
          있습니다.
        </p>
      {:else}
        <form
          method="POST"
          action="?/promulgate"
          class="grid"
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
                const issues = d?.issues as Record<string, string> | undefined;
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
          <label>공포일 <input type="date" value={data.today} disabled /></label
          >
          <label
            >시행일 <input
              type="date"
              name="effectiveAt"
              min={data.today}
              bind:value={effectiveAt}
            /></label
          >
          <label class="check wide"
            ><input type="checkbox" name="sendMail" bind:checked={sendMail} />
            전체 회원에게 메일 보내기 (수신 동의한 회원에게 공포문 링크를 보냅니다)</label
          >
          <input type="hidden" name="version" value={version} />
          {#if !confirming}
            <div class="wide">
              <button
                type="button"
                class="paper-btn primary"
                disabled={!effectiveAt || effectiveAt < data.today}
                onclick={() => (confirming = true)}>공포하기…</button
              >
            </div>
          {:else}
            <div class="wide confirm" role="alertdialog" aria-label="공포 확인">
              <p>
                <strong>{meta.title}</strong>을(를) 공포일 {data.today}, 시행일
                {effectiveAt}로 공포합니다. 공포한 판은 고칠 수 없고 공개 화면에
                바로 게시됩니다. 메일: {sendMail
                  ? "수신 동의한 전체 회원에게 보냄"
                  : "보내지 않음"}.
              </p>
              <input type="hidden" name="confirmed" value="yes" />
              <button
                type="submit"
                class="paper-btn primary"
                disabled={promulgating}
                >{promulgating ? "공포 중…" : "공포 확정"}</button
              >
              <button
                type="button"
                class="paper-btn"
                onclick={() => (confirming = false)}>취소</button
              >
            </div>
          {/if}
        </form>
      {/if}
    </section>

    <section class="panel" aria-labelledby="withdraw-title">
      <h2 id="withdraw-title">철회</h2>
      <form method="POST" action="?/withdraw" use:enhance class="withdraw">
        <p class="help">
          철회한 초안은 다시 열 수 없습니다(새 개정안을 만드세요).
        </p>
        <button class="paper-btn small danger" type="submit">초안 철회</button>
      </form>
    </section>
  {/if}
</article>

<style>
  .charter-editor {
    min-width: 0;
  }
  .crumbs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: baseline;
    font-size: 0.85rem;
  }
  .status {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    padding: 0.1rem 0.4rem;
    border: 1px solid var(--latex-accent);
    color: var(--latex-accent);
  }
  h2 {
    font-size: 1.05rem;
    margin: 1.4rem 0 0.6rem;
  }
  h3 {
    font-size: 0.95rem;
    margin: 1.2rem 0 0.4rem;
  }
  .help {
    color: var(--latex-muted);
    font-size: 0.82rem;
  }
  .notice {
    padding: 0.6rem 0.8rem;
    border-left: 4px solid var(--latex-accent);
  }
  .notice.error {
    border-left-color: var(--color-danger-text, #b00);
  }
  .conflict {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .conflict p {
    flex-basis: 100%;
    margin: 0;
  }
  .record {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.25rem 0.8rem;
    font-size: 0.88rem;
  }
  .record dt {
    color: var(--latex-muted);
  }
  .record dd {
    margin: 0;
    white-space: pre-wrap;
  }
  .panel {
    border: 1px solid var(--latex-rule);
    padding: 0.4rem 0.9rem 0.9rem;
    margin: 1rem 0;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.6rem;
  }
  .grid label {
    display: grid;
    gap: 0.25rem;
    font-size: 0.8rem;
    min-width: 0;
  }
  .grid .wide {
    grid-column: 1 / -1;
  }
  .grid label.check {
    display: flex;
    gap: 0.45rem;
    align-items: center;
  }
  .issue {
    color: var(--color-danger-text, #b00);
    font-size: 0.78rem;
  }
  input,
  select,
  textarea {
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--latex-rule);
    background: var(--latex-bg);
    color: var(--latex-text);
    font-family: var(--font-body);
    max-width: 100%;
    min-width: 0;
  }
  .doc-tabs,
  .view-tabs {
    display: flex;
    flex-wrap: wrap;
    border: 1px solid var(--latex-rule);
    margin-bottom: 0.6rem;
  }
  .doc-tabs button,
  .view-tabs button {
    flex: 1 1 6rem;
    border: 0;
    border-right: 1px solid var(--latex-rule);
    background: transparent;
    color: var(--latex-text);
    padding: 0.5rem;
    min-height: 2.5rem;
    cursor: pointer;
    font-size: 0.8rem;
  }
  .doc-tabs button:last-child,
  .view-tabs button:last-child {
    border-right: 0;
  }
  [aria-selected="true"] {
    background: var(--latex-text) !important;
    color: var(--latex-bg) !important;
  }
  .tree {
    min-width: 0;
  }
  .add-top {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.5rem 0;
  }
  .problems {
    color: var(--color-danger-text, #b00);
    font-size: 0.8rem;
  }
  .doc-meta {
    margin-bottom: 0.6rem;
  }
  .save-bar {
    position: sticky;
    bottom: env(safe-area-inset-bottom, 0px);
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    justify-content: flex-end;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--latex-rule);
    background: var(--latex-bg);
  }
  .save-bar .state {
    margin-right: auto;
    font-size: 0.8rem;
  }
  .diff {
    display: grid;
    border: 1px solid var(--latex-rule);
    font-size: 0.85rem;
  }
  .diff-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    border-bottom: 1px solid var(--latex-rule);
  }
  .diff-row > div {
    padding: 0.45rem 0.55rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .diff-row > div + div {
    border-left: 1px solid var(--latex-rule);
  }
  .diff-row.head {
    font-weight: 700;
    background: color-mix(in srgb, var(--latex-rule) 25%, transparent);
  }
  .diff-row[data-status="added"] .new,
  .diff-row[data-status="removed"] .old {
    background: color-mix(in srgb, var(--latex-accent) 8%, transparent);
  }
  .tag {
    font-family: var(--font-mono);
    font-size: 0.62rem;
    border: 1px solid currentColor;
    padding: 0 0.3rem;
    margin-left: 0.3rem;
    color: var(--latex-accent);
  }
  .preview {
    border: 1px solid var(--latex-rule);
    padding: 0.4rem 0.9rem;
    font-size: 0.92rem;
  }
  .addenda-title {
    text-align: center;
  }
  .confirm {
    border: 2px solid var(--latex-accent);
    padding: 0.6rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .confirm p {
    flex-basis: 100%;
    margin: 0;
  }
  .withdraw {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: center;
  }
  @media (max-width: 620px) {
    .grid {
      grid-template-columns: 1fr;
    }
    .diff-row {
      grid-template-columns: 1fr;
    }
    .diff-row > div + div {
      border-left: 0;
      border-top: 1px dashed var(--latex-rule);
    }
    .diff-row.head {
      display: none;
    }
    .old::before {
      content: "현행 ";
      font-family: var(--font-mono);
      font-size: 0.65rem;
      color: var(--latex-muted);
    }
    .new::before {
      content: "개정 ";
      font-family: var(--font-mono);
      font-size: 0.65rem;
      color: var(--latex-muted);
    }
  }
</style>
