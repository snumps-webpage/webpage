<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import { deserialize, enhance } from "$app/forms";
  import { beforeNavigate, invalidateAll, replaceState } from "$app/navigation";
  import { page } from "$app/state";
  import { v7 as uuidv7 } from "uuid";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import { uploadAdminFile } from "$lib/client/api";
  import { mountEmlEditor, type EmlEditor } from "$lib/client/eml-editor";
  import { uploadFileProblem, uploadLimitMb } from "$lib/domain/uploads";
  import type {
    BroadcastPreview,
    BroadcastProblem,
    DraftProblem,
    MailBroadcastRecord as MailBroadcast,
  } from "$lib/domain/mail-broadcast";

  let { data } = $props();
  const recent = $derived(data.recent as MailBroadcast[]);

  const PURPOSE = "broadcast-eml";
  const accept = ".eml,message/rfc822";
  const limitMb = uploadLimitMb(PURPOSE);

  const PROBLEMS: Record<
    | BroadcastProblem
    | DraftProblem
    | "duplicate"
    | "no-recipients"
    | "send-failed"
    | "save-failed",
    string
  > = {
    "bad-key": "업로드 경로가 올바르지 않습니다. 파일을 다시 올려 주세요.",
    missing: "올린 파일을 찾지 못했습니다. 다시 올려 주세요.",
    "too-large": `${limitMb}MB를 넘는 파일은 올릴 수 없습니다.`,
    unreadable: "메일 파일(.eml)로 읽을 수 없습니다.",
    "no-subject": "제목이 없는 메일입니다.",
    "no-body": "본문이 없는 메일입니다.",
    duplicate: "이미 발송된 메일입니다.",
    "no-recipients": "받을 회원이 없습니다.",
    "send-failed": "시험 발송에 실패했습니다.",
    "too-large-draft": "본문이 너무 커서 저장할 수 없습니다.",
    "bad-input": "편집 내용을 읽을 수 없습니다. 다시 시도해 주세요.",
    "save-failed": "저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
  };
  const STATUS: Record<string, string> = {
    sent: "발송 완료",
    partial: "일부 실패",
    failed: "실패",
    sending: "발송 중",
  };

  let input = $state<HTMLInputElement | null>(null);
  let previewForm = $state<HTMLFormElement | null>(null);
  let s3Key = $state("");
  let preview = $state<BroadcastPreview | null>(null);
  // 편집 가능하면 응답이 본문과 꼬리말 조각을 따로 줌 (D-000208)
  const previewDoc = $derived(
    preview === null
      ? null
      : preview.editableHtml !== null
        ? preview.editableHtml + (preview.footerHtml ?? "")
        : preview.html,
  );
  let existing = $state<MailBroadcast | null>(null);
  let uploading = $state(false);
  let busy = $state<"preview" | "test" | "send" | null>(null);
  let errorMessage = $state<string | null>(null);
  let testNotice = $state<string | null>(null);
  let sendUnknown = $state(false);
  let duplicateSeen = $state(false);
  let sendResult = $state<{ row: MailBroadcast; skipped: number } | null>(null);

  // 편집 상태
  let editing = $state(false);
  let editorHost = $state<HTMLDivElement | null>(null);
  let editor: EmlEditor | null = null;
  let mountToken = 0;
  let loadingEditor = $state(false);
  let editSubject = $state("");
  let removed = $state<number[]>([]);
  let savedAt = $state<string | null>(null);
  let dirty = $state(false);
  let changeSeq = 0;
  let saving = $state(false);
  // 저장·발송 제출이 끝날 때까지 편집을 막는다(발송 내용 = 화면 내용).
  let locked = $state(false);

  function setLocked(v: boolean) {
    locked = v;
    // 전체 발송 성공 뒤에는 잠금을 풀어도 다시 잠김(D-000216-c).
    editor?.setReadOnly(v || !!sendResult);
  }

  // 올린 파일의 키를 주소 ?upload=에 남겨 새로고침 뒤 같은 업로드·초안을 다시 연다(D-000218 — `key`는 Preview 로그인 우회가 지우는 이름이라 피함).
  // replaceState는 기록을 쌓지 않고 load·beforeNavigate를 일으키지 않는다.
  function setKeyInUrl(key: string | null) {
    try {
      const url = new URL(page.url);
      if (key) url.searchParams.set("upload", key);
      else url.searchParams.delete("upload");
      if (url.href !== page.url.href) replaceState(url, page.state);
    } catch {
      // 라우터가 준비되기 전이면 주소만 못 남기고 화면 동작은 그대로다.
    }
  }

  onMount(async () => {
    const key = page.url.searchParams.get("upload");
    if (!key) return;
    s3Key = key;
    await tick();
    previewForm?.requestSubmit();
  });

  const problemText = (code: unknown) =>
    (PROBLEMS as Record<string, string>)[String(code)] ??
    "처리하지 못했습니다.";
  const when = (iso: string) => new Date(iso).toLocaleString("ko-KR");

  const alreadySent = $derived(
    existing?.status === "sent" || existing?.status === "partial",
  );
  const blocked = $derived(
    alreadySent || existing?.status === "sending" || duplicateSeen,
  );

  function markChanged() {
    changeSeq += 1;
    dirty = true;
  }

  function destroyEditor() {
    mountToken += 1;
    editor?.destroy();
    editor = null;
    editing = false;
    loadingEditor = false;
    editSubject = "";
    removed = [];
    savedAt = null;
    dirty = false;
  }

  async function openEditor() {
    if (!preview || preview.editableHtml === null || editing) return;
    const token = ++mountToken;
    const html = preview.editableHtml;
    const draft = preview.draft;
    editSubject = draft?.subject ?? preview.subject;
    removed = draft ? [...draft.removedAttachments] : [];
    savedAt = draft?.savedAt ?? null;
    dirty = false;
    editing = true;
    loadingEditor = true;
    errorMessage = null;
    await tick();
    try {
      if (!editorHost) throw new Error("no host");
      const mounted = await mountEmlEditor(editorHost, html, markChanged);
      if (token !== mountToken) {
        mounted.destroy();
        return;
      }
      editor = mounted;
    } catch {
      if (token !== mountToken) return;
      destroyEditor();
      errorMessage =
        "편집기를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
    } finally {
      if (token === mountToken) loadingEditor = false;
    }
  }

  function toggleRemoved(i: number, checked: boolean) {
    removed = checked
      ? [...removed, i].sort((a, b) => a - b)
      : removed.filter((x) => x !== i);
    markChanged();
  }

  /** 초안 저장. 성공하면 true. refresh면 미리보기를 다시 요청한다. */
  async function saveDraft(
    refresh: boolean,
    keepLock = false,
  ): Promise<boolean> {
    if (!editor || saving) return false;
    saving = true;
    setLocked(true);
    errorMessage = null;
    const seq = changeSeq;
    try {
      const body = new FormData();
      body.set("s3Key", s3Key);
      body.set("subject", editSubject);
      body.set("html", editor.getHtml());
      body.set("removed", removed.join(","));
      const response = await fetch("?/saveDraft", {
        method: "POST",
        body,
        headers: { "x-sveltekit-action": "true" },
      });
      // 요청이 너무 크면 플랫폼이 JSON이 아닌 응답으로 413을 돌려줌(D-000216-d).
      if (response.status === 413) {
        errorMessage = PROBLEMS["too-large-draft"];
        return false;
      }
      const result = deserialize(await response.text());
      if (result.type === "success") {
        savedAt = String(
          (result.data as Record<string, unknown> | undefined)?.savedAt ??
            new Date().toISOString(),
        );
        if (seq === changeSeq) dirty = false;
        if (refresh) previewForm?.requestSubmit();
        return true;
      }
      const code =
        result.type === "failure"
          ? (result.data as Record<string, unknown> | undefined)?.error
          : null;
      errorMessage =
        code === "SERVICE_UNAVAILABLE" || code === null || code === undefined
          ? PROBLEMS["save-failed"]
          : problemText(code);
      return false;
    } catch {
      errorMessage = PROBLEMS["save-failed"];
      return false;
    } finally {
      saving = false;
      if (!keepLock) setLocked(false);
    }
  }

  /** 시험·전체 발송: 저장하지 않은 변경을 먼저 저장하고, 실패하면 보내지 않는다. */
  async function submitAfterSave(event: MouseEvent) {
    const form = (event.currentTarget as HTMLButtonElement).form;
    if (!form) return;
    if (editing) {
      setLocked(true);
      // 제출이 끝날 때까지(handle 콜백) 잠금 유지. 저장 실패면 바로 푼다.
      if (dirty && !(await saveDraft(false, true))) {
        setLocked(false);
        return;
      }
    }
    form.requestSubmit();
  }

  beforeNavigate(({ cancel, type }) => {
    // 새로고침·탭 닫기(leave)는 beforeunload가 처리한다.
    if (
      type !== "leave" &&
      dirty &&
      !confirm("저장하지 않은 편집 내용이 있습니다. 떠날까요?")
    )
      cancel();
  });
  onDestroy(() => {
    mountToken += 1;
    editor?.destroy();
    editor = null;
  });

  function reset() {
    destroyEditor();
    preview = null;
    existing = null;
    errorMessage = null;
    testNotice = null;
    sendResult = null;
    sendUnknown = false;
    duplicateSeen = false;
  }

  async function onPick() {
    if (
      dirty &&
      !confirm("저장하지 않은 편집 내용이 있습니다. 다른 파일을 열까요?")
    ) {
      if (input) input.value = "";
      return;
    }
    reset();
    s3Key = "";
    setKeyInUrl(null);
    const picked = input?.files?.[0];
    if (!picked) return;
    // 일부 브라우저는 .eml의 type을 비워 둔다.
    const file = picked.type
      ? picked
      : new File([picked], picked.name, { type: "message/rfc822" });
    const problem = uploadFileProblem(PURPOSE, file);
    if (problem) {
      errorMessage =
        problem === "size"
          ? PROBLEMS["too-large"]
          : problem === "empty"
            ? "빈 파일은 올릴 수 없습니다."
            : "메일 파일(.eml)만 올릴 수 있습니다.";
      return;
    }
    uploading = true;
    try {
      const uploaded = await uploadAdminFile(file, PURPOSE, uuidv7());
      s3Key = uploaded.s3Key;
      setKeyInUrl(s3Key);
      // hidden 입력에 값이 반영된 뒤 미리보기를 제출한다.
      await tick();
      previewForm?.requestSubmit();
    } catch (error) {
      errorMessage =
        error instanceof Error
          ? error.message
          : "파일을 업로드하지 못했습니다.";
    } finally {
      uploading = false;
    }
  }

  type Result = { type: string; data?: Record<string, unknown> };

  const handle =
    (op: "preview" | "test" | "send") =>
    ({ cancel }: { cancel: () => void }) => {
      // enhance는 defaultPrevented를 보지 않으므로 확인은 여기서 cancel()로 막는다.
      if (
        op === "send" &&
        (!preview || !confirm(`${preview.recipientCount}명에게 발송합니다`))
      ) {
        cancel();
        setLocked(false);
        return;
      }
      busy = op;
      errorMessage = null;
      return async ({ result }: { result: Result }) => {
        busy = null;
        if (op !== "preview") setLocked(false);
        const d = result.data ?? {};
        if (result.type === "success") {
          if (op === "preview") {
            preview = d.preview as BroadcastPreview;
            existing = preview.existing;
          } else if (op === "test") {
            testNotice = "내게 시험 발송했습니다.";
          } else {
            sendResult = {
              row: d.row as MailBroadcast,
              skipped: Number(d.skipped ?? 0),
            };
            setLocked(false);
            setKeyInUrl(null);
            await invalidateAll();
          }
        } else if (result.type === "failure") {
          if (d.error === "SERVICE_UNAVAILABLE") {
            // 발송 결과를 기록하지 못했을 수 있다: 행은 sending으로 남는다.
            if (op === "send") sendUnknown = true;
            else
              errorMessage = "일시적인 오류입니다. 잠시 뒤 다시 시도해 주세요.";
          } else errorMessage = problemText(d.error);
          if (
            op === "preview" &&
            (d.error === "missing" || d.error === "bad-key")
          ) {
            // 키가 무효: 새로고침해도 다시 열 수 없다.
            s3Key = "";
            setKeyInUrl(null);
          }
          if (d.error === "duplicate") {
            duplicateSeen = true;
            if (d.existing) existing = d.existing as MailBroadcast;
          }
        } else {
          errorMessage = "처리하지 못했습니다.";
        }
      };
    };
</script>

<svelte:window
  onbeforeunload={(e) => {
    if (dirty) e.preventDefault();
  }}
/>

<svelte:head><title>메일 업로드 · SNUMPS Admin</title></svelte:head>

<article>
  <PageHead title="메일 업로드" meta="관리 · .eml 일괄 발송">
    {#snippet lead()}<p>
        Gmail에서 내려받은 <code>.eml</code> 파일을 올리면 수신 동의한 회원 전원에게
        Bcc로 발송합니다. 미리보기와 내게 시험 발송으로 확인한 뒤 전체 발송하세요.
      </p>{/snippet}
  </PageHead>

  <div class="p-body">
    {#if errorMessage}<p class="bc-flash p-status p-status--error" role="alert">
        {errorMessage}
      </p>{/if}

    <div class="p-section-head bc-section">
      <SectionHeading>1. 파일 선택</SectionHeading>
    </div>
    <label class="file-pick">
      <span class="p-label">.eml 파일 (최대 {limitMb}MB)</span>
      <input
        bind:this={input}
        type="file"
        {accept}
        disabled={uploading || busy !== null || locked}
        onchange={onPick}
      />
    </label>
    {#if uploading}<p class="p-hint" role="status">업로드 중…</p>{/if}

    <form
      bind:this={previewForm}
      method="POST"
      action="?/preview"
      use:enhance={handle("preview")}
    >
      <input type="hidden" name="s3Key" value={s3Key} />
    </form>

    {#if preview}
      <div class="p-section-head bc-section">
        <SectionHeading>2. 미리보기</SectionHeading>
      </div>
      <div class="preview-record">
        <h3>{preview.subject}</h3>
        <p class="description">수신자 {preview.recipientCount}명</p>
        {#if preview.attachments.length > 0}
          <p class="subject-preview">
            <span class="p-label">첨부</span>
            {#each preview.attachments as a, i (i)}
              <span class="p-tag"
                >{a.filename ?? "(이름 없음)"}{a.inline
                  ? " · 본문 포함"
                  : ""}{preview.draft?.removedAttachments.includes(i)
                  ? " · 제외"
                  : ""}</span
              >
            {/each}
          </p>
        {/if}
        {#if previewDoc !== null}
          <iframe sandbox="" srcdoc={previewDoc} title="미리보기"></iframe>
        {:else}
          {#if preview.htmlOmitted}
            <p class="bc-flash p-status" role="status">
              본문이 커서 미리보기 대신 텍스트로 보여 줍니다. 실제 모양은 [내게
              시험 발송]으로 확인하세요.
            </p>
          {/if}
          {#if preview.textTruncated}
            <p class="bc-flash p-status" role="status">
              본문이 길어 앞부분만 보여 줍니다. 실제 모양은 [내게 시험 발송]으로
              확인하세요.
            </p>
          {/if}
          <pre class="text-preview">{preview.text}</pre>
        {/if}
      </div>

      {#if preview.editable}
        {#if !editing}
          <div class="row-actions">
            <button
              class="p-btn"
              type="button"
              disabled={busy !== null || blocked || !!sendResult}
              onclick={openEditor}>편집</button
            >
            {#if preview.draft}
              <span class="description"
                >저장된 초안 있음 · 저장됨 {when(preview.draft.savedAt)}</span
              >
            {/if}
          </div>
        {/if}
      {:else}
        <p class="bc-flash p-status" role="status">
          {preview.notEditableReason === "no-html"
            ? "HTML 본문이 없는 메일이라 편집할 수 없습니다. 원본 그대로 보낼 수 있습니다."
            : "본문이 커서 편집할 수 없습니다. 원본 그대로 보낼 수 있습니다."}
        </p>
      {/if}

      {#if editing}
        <section class="editor-area" aria-label="편집">
          <label>
            <span class="p-label">제목</span>
            <input
              class="p-input"
              type="text"
              bind:value={editSubject}
              oninput={markChanged}
              disabled={locked || !!sendResult}
            />
          </label>
          {#if loadingEditor}<p class="p-hint" role="status">
              편집기 불러오는 중…
            </p>{/if}
          <div class="editor-host" bind:this={editorHost}></div>
          {#if preview.attachments.length > 0}
            <ul class="attach-list">
              {#each preview.attachments as a, i (i)}
                <li>
                  {#if a.inBody}
                    <span class="p-tag">본문 사진</span>
                    {a.filename ?? "(이름 없음)"}
                    <span class="description">본문에서 지우면 빠집니다</span>
                  {:else}
                    <label class="p-check">
                      <input
                        type="checkbox"
                        checked={removed.includes(i)}
                        disabled={locked || !!sendResult}
                        onchange={(e) =>
                          toggleRemoved(i, e.currentTarget.checked)}
                      />
                      빼기 · {a.filename ?? "(이름 없음)"}
                    </label>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
          <div class="row-actions">
            <button
              class="p-btn p-btn--primary"
              type="button"
              disabled={loadingEditor ||
                saving ||
                busy !== null ||
                !!sendResult}
              onclick={() => saveDraft(true)}
              >{saving ? "저장 중…" : "저장"}</button
            >
            {#if savedAt}
              <span class="description"
                >저장됨 {when(savedAt)}{dirty
                  ? " · 저장하지 않은 변경 있음"
                  : ""}</span
              >
            {:else if dirty}
              <span class="description">저장하지 않은 변경 있음</span>
            {/if}
          </div>
        </section>
      {/if}

      {#if sendUnknown}
        <p class="bc-flash p-status p-status--error" role="alert">
          결과를 확인하지 못했습니다. 최근 발송 기록이 '진행 중'이면 Gmail
          보낸편지함을 확인하세요.
        </p>
      {/if}
      {#if existing && alreadySent}
        <p class="bc-flash p-status p-status--error" role="alert">
          이미 발송됨 ({when(existing.startedAt)} · {existing.sentBy} · {STATUS[
            existing.status
          ]})
        </p>
      {:else if existing?.status === "sending"}
        <p class="bc-flash p-status p-status--error" role="alert">
          결과 불명 — Gmail 보낸편지함을 확인하세요
        </p>
      {:else if existing?.status === "failed"}
        <p class="bc-flash p-status" role="status">
          이전 발송이 실패해 다시 보낼 수 있습니다
        </p>
      {/if}

      {#if testNotice}<p class="bc-flash p-status" role="status">
          {testNotice}
        </p>{/if}
      {#if sendResult?.row.status === "failed"}
        <p class="bc-flash p-status p-status--error" role="alert">
          발송에 실패했습니다. 다시 보내려면 파일을 다시 올려 주세요.
        </p>
      {/if}
      {#if sendResult}
        <p class="bc-flash p-status" role="status">
          {STATUS[sendResult.row.status]} · 성공 {sendResult.row
            .batchesSent}묶음 / 실패 {sendResult.row.batchesFailed}묶음
          {#if sendResult.skipped >= 1}
            · 주소 형식 문제로 {sendResult.skipped}명 제외{/if}
        </p>
      {/if}

      <div class="row-actions">
        <form method="POST" action="?/test" use:enhance={handle("test")}>
          <input type="hidden" name="s3Key" value={s3Key} />
          <button
            class="p-btn"
            type="button"
            disabled={busy !== null || saving || loadingEditor}
            onclick={submitAfterSave}
            >{busy === "test" ? "발송 중…" : "내게 시험 발송"}</button
          >
        </form>
        <form method="POST" action="?/send" use:enhance={handle("send")}>
          <input type="hidden" name="s3Key" value={s3Key} />
          <button
            class="p-btn p-btn--primary"
            type="button"
            onclick={submitAfterSave}
            disabled={busy !== null ||
              saving ||
              loadingEditor ||
              blocked ||
              sendUnknown ||
              !!sendResult}>{busy === "send" ? "발송 중…" : "전체 발송"}</button
          >
        </form>
      </div>
    {/if}

    <div class="p-section-head bc-section">
      <SectionHeading>최근 발송 (20건)</SectionHeading>
    </div>
    {#if recent.length === 0}
      <p class="p-empty">발송 기록이 없습니다.</p>
    {:else}
      <div class="p-table-wrap">
        <div class="p-table-scroll">
          <table class="p-table p-table--stack recent">
            <thead>
              <tr
                ><th scope="col">제목</th><th scope="col">보낸 사람</th><th
                  scope="col">시각</th
                ><th scope="col" class="is-end">수신자</th><th scope="col"
                  >상태</th
                ></tr
              >
            </thead>
            <tbody>
              {#each recent as r (r.id)}
                <tr>
                  <th scope="row">{r.subject}</th>
                  <td data-label="보낸 사람">{r.sentBy}</td>
                  <td class="is-mono" data-label="시각">{when(r.startedAt)}</td>
                  <td class="is-end is-mono" data-label="수신자"
                    >{r.recipientCount}명</td
                  >
                  <td data-label="상태"
                    ><span class="p-tag">{STATUS[r.status] ?? r.status}</span
                    ></td
                  >
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {/if}
  </div>
</article>

<style>
  .bc-section {
    margin: 48px 0 12px;
  }
  .bc-section:first-of-type {
    margin-top: 0;
  }
  .bc-flash {
    margin: 12px 0;
  }
  code {
    font-family: var(--font-mono);
    font-size: 0.85em;
  }
  .file-pick {
    display: block;
    max-width: 32rem;
  }
  .file-pick input {
    display: block;
    max-width: 100%;
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .preview-record {
    min-width: 0;
    padding-block: 16px;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 1px solid var(--rule);
  }
  h3 {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 1.125rem;
    font-weight: 600;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .description {
    margin: 4px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  .subject-preview {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px;
    margin: 10px 0 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .subject-preview .p-label {
    display: inline;
    margin: 0 4px 0 0;
  }
  .subject-preview :global(.p-tag) {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  iframe {
    box-sizing: border-box;
    width: 100%;
    height: 24rem;
    margin-top: 12px;
    border: 1px solid var(--rule);
    background: #fff;
  }
  .text-preview {
    margin: 12px 0 0;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .editor-area {
    display: grid;
    gap: 12px;
    min-width: 0;
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--rule);
  }
  .editor-host {
    min-width: 0;
  }
  .attach-list {
    margin: 0;
    padding: 0;
    list-style: none;
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .attach-list li {
    padding-block: 4px;
    overflow-wrap: anywhere;
  }
  .row-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 16px;
  }
  .row-actions form {
    margin: 0;
  }
  .recent th[scope="row"] {
    font-weight: 500;
    overflow-wrap: anywhere;
  }
</style>
