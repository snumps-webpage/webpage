<script lang="ts">
  import { enhance } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  let { data } = $props();
  const events = $derived(data.events);
  const templates = $derived(data.templates);
  const variables = $derived(data.variables);

  let openTemplateKey = $state<string | null>(null);
  let openRuleEvent = $state<string | null>(null);
  let creatingTemplate = $state(false);
  let openVariableKey = $state<string | null>(null);
  let creatingVariable = $state(false);
  let testMode = $state<"template" | "event">("template");
  let notice = $state<string | null>(null);
  let errorMessage = $state<string | null>(null);

  function submitAndRefresh(message: string) {
    return () =>
      async ({
        result,
        update,
      }: {
        result: { type: string; data?: { message?: string } };
        update: () => Promise<void>;
      }) => {
        if (result.type === "success") {
          notice = result.data?.message ?? message;
          errorMessage = null;
          openTemplateKey = null;
          openRuleEvent = null;
          creatingTemplate = false;
          openVariableKey = null;
          creatingVariable = false;
          await invalidateAll();
        } else {
          errorMessage = result.data?.message ?? "처리하지 못했습니다.";
          await update();
        }
      };
  }
</script>

<svelte:head><title>자동 메일 관리 · SNUMPS Admin</title></svelte:head>

<article>
  <PageHead title="자동 메일 관리" meta="관리 · 자동 메일 규칙과 템플릿">
    {#snippet lead()}<p>
        <strong>발송 규칙</strong>은 "이벤트가 발생하면 → 어떤 템플릿을 →
        누구에게" 보낼지를 정합니다. 이벤트(발생 시점)와 수신자 종류는 시스템에
        고정돼 있고, 규칙과 문구는 여기서 자유롭게 추가·제거·수정할 수 있습니다.
        수정할 때마다 직전 버전 1개가 보관되어 "직전으로 되돌리기"로 복구할 수
        있습니다. 커스텀 템플릿을 만들어 기존 이벤트에 부착하면 코드 없이 새
        자동 메일이 생깁니다. 본문의 <code>{"{{변수}}"}</code>는 발송 시 실제
        값으로 치환됩니다.
      </p>{/snippet}
  </PageHead>

  <div class="p-body">
    {#if notice}<p class="mail-flash p-status p-status--success" role="status">
        {notice}
      </p>{/if}
    {#if errorMessage}<p
        class="mail-flash p-status p-status--error"
        role="alert"
      >
        {errorMessage}
      </p>{/if}

    <div class="p-section-head mail-section">
      <SectionHeading number="§1">발송 규칙 (이벤트별)</SectionHeading>
    </div>
    <ul class="card-list">
      {#each events as ev (ev.event)}
        <li>
          <header>
            <div>
              <h3>{ev.name}</h3>
              <p class="description">
                {ev.description} · 변수: {#each ev.variables as v (v)}<code
                    >{"{{" + v + "}}"}</code
                  >{/each}
              </p>
            </div>
            <div class="badges">
              {#if ev.materialized}<span class="p-tag p-tag--accent"
                  >수정됨</span
                >{:else}<span class="p-tag">기본값</span>{/if}
            </div>
          </header>

          <ul class="rule-list">
            {#each ev.rules as rule (rule.id ?? `${rule.templateKey}:${rule.recipient}`)}
              <li class:disabled={!rule.enabled}>
                <span class="rule-desc">
                  <strong>{rule.templateName}</strong> → {rule.recipientLabel}
                  {#if !rule.enabled}<span class="p-tag p-tag--warn">꺼짐</span
                    >{/if}
                </span>
                <span class="rule-actions">
                  <form
                    method="POST"
                    action="?/toggleRule"
                    use:enhance={submitAndRefresh(
                      rule.enabled ? "규칙을 껐습니다" : "규칙을 켰습니다",
                    )}
                  >
                    <input type="hidden" name="event" value={ev.event} />
                    <input type="hidden" name="ruleId" value={rule.id ?? ""} />
                    <input
                      type="hidden"
                      name="templateKey"
                      value={rule.templateKey}
                    />
                    <input
                      type="hidden"
                      name="recipient"
                      value={rule.recipient}
                    />
                    <input
                      type="hidden"
                      name="enabled"
                      value={rule.enabled ? "false" : "true"}
                    />
                    <button type="submit" class="p-btn p-btn--sm"
                      >{rule.enabled ? "끄기" : "켜기"}</button
                    >
                  </form>
                  <form
                    method="POST"
                    action="?/removeRule"
                    use:enhance={submitAndRefresh("규칙을 제거했습니다")}
                  >
                    <input type="hidden" name="event" value={ev.event} />
                    <input type="hidden" name="ruleId" value={rule.id ?? ""} />
                    <input
                      type="hidden"
                      name="templateKey"
                      value={rule.templateKey}
                    />
                    <input
                      type="hidden"
                      name="recipient"
                      value={rule.recipient}
                    />
                    <button type="submit" class="p-btn p-btn--sm p-btn--danger"
                      >제거</button
                    >
                  </form>
                </span>
              </li>
            {:else}
              <li class="empty-rule p-status">
                발송 규칙 없음 — 이 이벤트에서는 메일이 나가지 않습니다.
              </li>
            {/each}
          </ul>

          <div class="row-actions">
            {#if openRuleEvent === ev.event}
              <form
                method="POST"
                action="?/addRule"
                class="add-rule"
                use:enhance={submitAndRefresh("규칙을 추가했습니다")}
              >
                <input type="hidden" name="event" value={ev.event} />
                <label>
                  <span class="p-label">템플릿</span>
                  <select class="p-select" name="templateKey" required>
                    {#each templates as t (t.key)}<option value={t.key}
                        >{t.name}</option
                      >{/each}
                  </select>
                </label>
                <label>
                  <span class="p-label">수신자</span>
                  <select class="p-select" name="recipient" required>
                    {#each ev.allowedRecipients as r (r.key)}<option
                        value={r.key}>{r.label}</option
                      >{/each}
                  </select>
                </label>
                <button type="submit" class="p-btn p-btn--primary p-btn--sm"
                  >추가</button
                >
                <button
                  type="button"
                  class="p-btn p-btn--sm"
                  onclick={() => (openRuleEvent = null)}>닫기</button
                >
              </form>
            {:else}
              <button
                type="button"
                class="p-btn p-btn--sm"
                onclick={() => (openRuleEvent = ev.event)}>규칙 추가</button
              >
              {#if ev.canRevert}
                <form
                  method="POST"
                  action="?/revertEvent"
                  use:enhance={submitAndRefresh("직전 규칙으로 되돌렸습니다")}
                >
                  <input type="hidden" name="event" value={ev.event} />
                  <button type="submit" class="p-btn p-btn--sm"
                    >직전으로 되돌리기</button
                  >
                </form>
              {/if}
            {/if}
          </div>
        </li>
      {/each}
    </ul>

    <div class="p-section-head mail-section">
      <SectionHeading number="§2">템플릿 (문구)</SectionHeading>
    </div>
    <div class="row-actions section-actions">
      {#if creatingTemplate}
        <form
          method="POST"
          action="?/createTemplate"
          class="create-form"
          use:enhance={submitAndRefresh(
            "커스텀 템플릿을 만들었습니다 — 발송하려면 규칙에 부착하세요",
          )}
        >
          <label
            ><span class="p-label">이름</span><input
              class="p-input"
              type="text"
              name="name"
              required
              placeholder="예: 세미나 리마인더"
            /></label
          >
          <label
            ><span class="p-label">제목</span><input
              class="p-input"
              type="text"
              name="subject"
              required
            /></label
          >
          <label
            ><span class="p-label">본문</span><textarea
              name="body"
              rows="6"
              required></textarea></label
          >
          <div class="row-actions">
            <button type="submit" class="p-btn p-btn--primary p-btn--sm"
              >만들기</button
            >
            <button
              type="button"
              class="p-btn p-btn--sm"
              onclick={() => (creatingTemplate = false)}>닫기</button
            >
          </div>
        </form>
      {:else}
        <button
          type="button"
          class="p-btn p-btn--sm"
          onclick={() => (creatingTemplate = true)}>커스텀 템플릿 만들기</button
        >
      {/if}
    </div>

    <ul class="card-list">
      {#each templates as t (t.key)}
        <li class:disabled={!t.enabled}>
          <header>
            <div>
              <h3>{t.name}</h3>
              <p class="description">{t.description}</p>
            </div>
            <div class="badges">
              {#if t.isCustom}<span class="p-tag p-tag--accent">커스텀</span
                >{:else if t.customized}<span class="p-tag p-tag--accent"
                  >수정됨</span
                >{:else}<span class="p-tag">기본값</span>{/if}
              {#if !t.enabled}<span class="p-tag p-tag--warn">발송 꺼짐</span
                >{/if}
            </div>
          </header>

          {#if openTemplateKey === t.key}
            <form
              method="POST"
              action="?/save"
              use:enhance={submitAndRefresh(`'${t.name}' 저장됨`)}
            >
              <input type="hidden" name="key" value={t.key} />
              <label>
                <span class="p-label">제목</span>
                <input
                  class="p-input"
                  type="text"
                  name="subject"
                  value={t.subject}
                  required
                />
              </label>
              <label>
                <span class="p-label">본문</span>
                <textarea class="p-textarea" name="body" rows="10" required
                  >{t.body}</textarea
                >
              </label>
              {#if t.variables.length}
                <p class="variables">
                  사용 가능한 변수: {#each t.variables as v (v)}<code
                      >{"{{" + v + "}}"}</code
                    >{/each}
                </p>
              {/if}
              <label class="enabled-toggle p-check">
                <input type="checkbox" name="enabled" checked={t.enabled} /> 발송
                활성화
              </label>
              <div class="row-actions">
                <button type="submit" class="p-btn p-btn--primary p-btn--sm"
                  >저장</button
                >
                <button
                  type="button"
                  class="p-btn p-btn--sm"
                  onclick={() => (openTemplateKey = null)}>닫기</button
                >
              </div>
            </form>
          {:else}
            <p class="subject-preview">
              <span class="p-label">제목</span>
              {t.subject}
            </p>
            <div class="row-actions">
              <button
                type="button"
                class="p-btn p-btn--sm"
                onclick={() => (openTemplateKey = t.key)}>편집</button
              >
              <form
                method="POST"
                action="?/toggle"
                use:enhance={submitAndRefresh(
                  t.enabled ? `'${t.name}' 발송 끔` : `'${t.name}' 발송 켬`,
                )}
              >
                <input type="hidden" name="key" value={t.key} />
                <input
                  type="hidden"
                  name="enabled"
                  value={t.enabled ? "false" : "true"}
                />
                <button type="submit" class="p-btn p-btn--sm"
                  >{t.enabled ? "발송 끄기" : "발송 켜기"}</button
                >
              </form>
              {#if t.canRevert}
                <form
                  method="POST"
                  action="?/revertTemplate"
                  use:enhance={submitAndRefresh(
                    `'${t.name}' 직전 버전으로 되돌림`,
                  )}
                >
                  <input type="hidden" name="key" value={t.key} />
                  <button type="submit" class="p-btn p-btn--sm"
                    >직전으로 되돌리기</button
                  >
                </form>
              {/if}
              {#if t.isCustom}
                <form
                  method="POST"
                  action="?/deleteTemplate"
                  use:enhance={submitAndRefresh(`'${t.name}' 삭제됨`)}
                >
                  <input type="hidden" name="key" value={t.key} />
                  <button type="submit" class="p-btn p-btn--danger p-btn--sm"
                    >삭제</button
                  >
                </form>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>

    <div class="p-section-head mail-section">
      <SectionHeading number="§3">공용 변수</SectionHeading>
    </div>
    <p class="scope-line p-hint">
      모든 템플릿에서 <code>{"{{변수}}"}</code>로 쓸 수 있는 고정 값입니다 (카톡
      링크 등). 이벤트가 발송 시점에 공급하는 변수(<code>{"{{name}}"}</code> 등)와
      이름이 겹치면 이벤트 값이 우선합니다.
    </p>
    <div class="row-actions section-actions">
      {#if creatingVariable}
        <form
          method="POST"
          action="?/saveVariable"
          class="create-form"
          use:enhance={submitAndRefresh("변수를 추가했습니다")}
        >
          <label
            ><span class="p-label">변수 이름 (영문)</span><input
              class="p-input"
              type="text"
              name="key"
              required
              pattern="[a-zA-Z][a-zA-Z0-9]*"
              placeholder="예: clubRoomLocation"
            /></label
          >
          <label
            ><span class="p-label">값</span><input
              class="p-input"
              type="text"
              name="value"
              required
            /></label
          >
          <label
            ><span class="p-label">설명</span><input
              class="p-input"
              type="text"
              name="description"
              placeholder="어디에 쓰는 값인지"
            /></label
          >
          <div class="row-actions">
            <button type="submit" class="p-btn p-btn--primary p-btn--sm"
              >추가</button
            >
            <button
              type="button"
              class="p-btn p-btn--sm"
              onclick={() => (creatingVariable = false)}>닫기</button
            >
          </div>
        </form>
      {:else}
        <button
          type="button"
          class="p-btn p-btn--sm"
          onclick={() => (creatingVariable = true)}>변수 추가</button
        >
      {/if}
    </div>
    <ul class="card-list">
      {#each variables as v (v.key)}
        <li>
          <header>
            <div>
              <h3><code>{"{{" + v.key + "}}"}</code></h3>
              <p class="description">{v.description || "설명 없음"}</p>
            </div>
            <div class="badges">
              {#if v.isCustom}<span class="p-tag p-tag--accent">커스텀</span
                >{:else if v.customized}<span class="p-tag p-tag--accent"
                  >수정됨</span
                >{:else}<span class="p-tag">기본값</span>{/if}
            </div>
          </header>
          {#if openVariableKey === v.key}
            <form
              method="POST"
              action="?/saveVariable"
              use:enhance={submitAndRefresh(`'${v.key}' 저장됨`)}
            >
              <input type="hidden" name="key" value={v.key} />
              <label
                ><span class="p-label">값</span><input
                  class="p-input"
                  type="text"
                  name="value"
                  value={v.value}
                  required
                /></label
              >
              <label
                ><span class="p-label">설명</span><input
                  class="p-input"
                  type="text"
                  name="description"
                  value={v.description}
                /></label
              >
              <div class="row-actions">
                <button type="submit" class="p-btn p-btn--primary p-btn--sm"
                  >저장</button
                >
                <button
                  type="button"
                  class="p-btn p-btn--sm"
                  onclick={() => (openVariableKey = null)}>닫기</button
                >
              </div>
            </form>
          {:else}
            <p class="subject-preview">
              <span class="p-label">값</span>
              {v.value}
            </p>
            <div class="row-actions">
              <button
                type="button"
                class="p-btn p-btn--sm"
                onclick={() => (openVariableKey = v.key)}>편집</button
              >
              {#if v.canRevert}
                <form
                  method="POST"
                  action="?/revertVariable"
                  use:enhance={submitAndRefresh(
                    `'${v.key}' 직전 버전으로 되돌림`,
                  )}
                >
                  <input type="hidden" name="key" value={v.key} />
                  <button type="submit" class="p-btn p-btn--sm"
                    >직전으로 되돌리기</button
                  >
                </form>
              {/if}
              {#if v.isCustom}
                <form
                  method="POST"
                  action="?/deleteVariable"
                  use:enhance={submitAndRefresh(`'${v.key}' 삭제됨`)}
                >
                  <input type="hidden" name="key" value={v.key} />
                  <button type="submit" class="p-btn p-btn--danger p-btn--sm"
                    >삭제</button
                  >
                </form>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>

    <div class="p-section-head mail-section">
      <SectionHeading number="§4">발송 테스트</SectionHeading>
    </div>
    <p class="scope-line p-hint">
      실제 메일을 지정 주소로 1회 발송해 문구와 변수 치환을 확인합니다. 변수는 <code
        >[예시 변수명]</code
      >으로 채워지고 제목에 <strong>[테스트]</strong>가 붙습니다.
      <strong>이벤트 테스트</strong>는 그 이벤트의 켜진 규칙 전부를 — 실제
      수신자 대신 — 입력한 주소로만 보냅니다 (회원·관리자에게 나가지 않음).
    </p>
    <div class="test-board">
      <div class="test-mode">
        <label class="p-check"
          ><input
            type="radio"
            name="testMode"
            value="template"
            checked={testMode === "template"}
            onchange={() => (testMode = "template")}
          /> 템플릿 하나</label
        >
        <label class="p-check"
          ><input
            type="radio"
            name="testMode"
            value="event"
            checked={testMode === "event"}
            onchange={() => (testMode = "event")}
          /> 이벤트(규칙 전체)</label
        >
      </div>
      {#if testMode === "template"}
        <form
          method="POST"
          action="?/testTemplate"
          class="add-rule"
          use:enhance={submitAndRefresh(
            "테스트 메일을 보냈습니다 — 수신함을 확인하세요",
          )}
        >
          <label
            ><span class="p-label">받는 주소</span><input
              class="p-input"
              type="email"
              name="to"
              required
              placeholder="me@snu.ac.kr"
            /></label
          >
          <label>
            <span class="p-label">템플릿</span>
            <select class="p-select" name="templateKey" required>
              {#each templates as t (t.key)}<option value={t.key}
                  >{t.name}</option
                >{/each}
            </select>
          </label>
          <button type="submit" class="p-btn p-btn--primary p-btn--sm"
            >테스트 발송</button
          >
        </form>
      {:else}
        <form
          method="POST"
          action="?/testEvent"
          class="add-rule"
          use:enhance={submitAndRefresh(
            "이벤트의 규칙별 테스트 메일을 보냈습니다 — 수신함을 확인하세요",
          )}
        >
          <label
            ><span class="p-label">받는 주소</span><input
              class="p-input"
              type="email"
              name="to"
              required
              placeholder="me@snu.ac.kr"
            /></label
          >
          <label>
            <span class="p-label">이벤트</span>
            <select class="p-select" name="event" required>
              {#each events as ev (ev.event)}<option value={ev.event}
                  >{ev.name}</option
                >{/each}
            </select>
          </label>
          <button type="submit" class="p-btn p-btn--primary p-btn--sm"
            >테스트 발송</button
          >
        </form>
      {/if}
    </div>
  </div>
</article>

<style>
  .p-body :global(.mail-section) {
    margin: 48px 0 12px;
  }
  .p-body > :global(.mail-section:first-of-type) {
    margin-top: 0;
  }
  .mail-flash {
    margin: 0 0 20px;
  }
  .scope-line {
    max-width: 44em;
    margin: 0 0 16px;
  }
  code {
    font-family: var(--font-mono);
    font-size: 0.85em;
  }
  .card-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--rule-strong);
  }
  .card-list > li {
    min-width: 0;
    padding-block: 18px;
    border-bottom: 1px solid var(--rule);
  }
  .card-list > li:last-child {
    border-bottom: 2px solid var(--rule-strong);
  }
  .card-list > li.disabled h3,
  .card-list > li.disabled .description {
    color: var(--ink-3);
  }
  .card-list > li > header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px 16px;
  }
  .card-list > li > header > div:first-child {
    flex: 1 1 18rem;
    min-width: 0;
  }
  h3 {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 1.0625rem;
    font-weight: 600;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .description {
    margin: 4px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }
  .description code {
    margin-left: 4px;
  }
  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .rule-list {
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--rule-strong);
    font-family: var(--font-sans);
    font-size: 0.875rem;
  }
  .rule-list > li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 8px 0;
    border-bottom: 1px solid var(--rule-row);
  }
  .rule-list > li.disabled .rule-desc {
    color: var(--ink-3);
  }
  .rule-list > li.empty-rule {
    color: var(--meta);
  }
  .rule-desc {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .rule-desc :global(.p-tag) {
    margin-left: 6px;
  }
  .rule-actions {
    display: flex;
    gap: 6px;
  }
  .rule-actions form,
  .row-actions form {
    margin: 0;
  }
  .subject-preview {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    margin: 10px 0 0;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    overflow-wrap: anywhere;
  }
  .subject-preview .p-label {
    display: inline;
    margin: 0;
  }
  form label {
    display: block;
    margin-top: 14px;
  }
  form label.p-check {
    display: flex;
  }
  .variables {
    margin: 8px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }
  .variables code {
    margin-right: 6px;
  }
  .row-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 8px;
    margin-top: 12px;
  }
  .section-actions {
    margin: 0 0 16px;
  }
  .add-rule {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 10px;
    width: 100%;
  }
  .add-rule label {
    flex: 1 1 14rem;
    min-width: 0;
    margin-top: 0;
  }
  .create-form {
    width: 100%;
    padding: 4px 0 16px;
    border-bottom: 1px solid var(--rule);
  }
  .create-form label:first-child {
    margin-top: 0;
  }
  .test-board {
    padding-top: 12px;
    border-top: 1px solid var(--rule);
  }
  .test-mode {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 20px;
    margin-bottom: 10px;
  }
  .test-mode label {
    margin: 0;
  }
</style>
