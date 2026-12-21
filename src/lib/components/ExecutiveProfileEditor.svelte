<script lang="ts">
  import { enhance } from "$app/forms";
  import { untrack } from "svelte";
  import {
    cohortLabel,
    LINKABLE_FIELDS,
    PROFILE_FIELDS,
    WITHDRAWN_FIELD_LABELS,
    WITHDRAWN_FIELDS,
    WITHDRAWN_NAME,
    type ExecutiveProfileFormFailure,
    type WithdrawnFieldKey,
  } from "$lib/domain/executive-profile";

  /**
   * 역대 회장단 프로필 편집기 — 본인 설정과 관리자 대리 편집이 같이 쓴다.
   *
   * - `public`: 공개 설정. 필드마다 비공개 / 회원 정보 사용(연동) / 직접 입력.
   * - `withdrawn`: 탈퇴한 사람의 자리에 남을 것(관리자 전용). 이름을 포함하고,
   *   연동은 없다 — 탈퇴 때의 스냅숏을 고쳐 적는다.
   *
   * 부모는 대상이나 저장된 설정이 바뀌면 {#key}로 다시 만든다; 검증 실패
   * 때는 입력한 값이 그대로 남는다.
   */
  type Setting = { source: string; value?: string };
  interface Props {
    mode?: "public" | "withdrawn";
    settings: Partial<Record<WithdrawnFieldKey, Setting>>;
    linked?: {
      department: string | null;
      cohort: string | null;
      email: string | null;
    };
    /** 관리자 편집일 때만 — 누구의 프로필인지 폼에 싣는다. */
    memberId?: string | null;
    failure?: ExecutiveProfileFormFailure | null;
  }
  let {
    mode = "public",
    settings,
    linked = { department: null, cohort: null, email: null },
    memberId = null,
    failure = null,
  }: Props = $props();

  const withdrawn = untrack(() => mode === "withdrawn");
  const fields: readonly WithdrawnFieldKey[] = withdrawn
    ? WITHDRAWN_FIELDS
    : PROFILE_FIELDS;
  const linkable = (field: WithdrawnFieldKey) =>
    !withdrawn && field !== "name" && LINKABLE_FIELDS[field];

  // Only this mode's fields are filled; the others are never read.
  type Draft = Record<WithdrawnFieldKey, { source: string; value: string }>;
  let draft = $state<Draft>(
    untrack(
      () =>
        Object.fromEntries(
          fields.map((field) => {
            const s = settings[field] ?? { source: "hidden" };
            return [
              field,
              {
                source: s.source,
                value: s.source === "custom" ? (s.value ?? "") : "",
              },
            ];
          }),
        ) as Draft,
    ),
  );
  let saving = $state(false);

  function linkedText(field: WithdrawnFieldKey): string | null {
    switch (field) {
      case "department":
        return linked.department;
      case "cohort":
        return linked.cohort ? cohortLabel(linked.cohort) : null;
      case "email":
        return linked.email;
      default:
        return null; // 이름·근황은 연동 원천이 없다
    }
  }

  /** 지금 고른 대로면 카드에 무엇이 나가는지. */
  function shown(field: WithdrawnFieldKey): string | null {
    const entry = draft[field];
    if (!entry) return null;
    if (entry.source === "member") return linkedText(field);
    const value = entry.value.trim();
    if (entry.source !== "custom" || !value) return null;
    return field === "cohort" ? cohortLabel(value) : value;
  }
  const preview = $derived({
    name: withdrawn ? (shown("name") ?? WITHDRAWN_NAME) : null,
    line: [shown("department"), shown("cohort")].filter(Boolean).join(" · "),
    email: shown("email"),
    bio: shown("bio"),
  });

  const INPUT_HINT: Record<WithdrawnFieldKey, string> = {
    name: "자리에 적을 이름",
    department: "예: 수리과학부",
    cohort: "입학년도 두 자리 (예: 18)",
    email: "공개할 이메일",
    bio: "근황 (200자 이내)",
  };
  const MAX_LENGTH: Record<WithdrawnFieldKey, number> = {
    name: 40,
    department: 40,
    cohort: 2,
    email: 100,
    bio: 200,
  };
</script>

<form
  class="profile-editor"
  method="POST"
  action={withdrawn ? "?/saveWithdrawn" : "?/save"}
  use:enhance={() => {
    saving = true;
    return async ({ update }) => {
      await update({ reset: false });
      saving = false;
    };
  }}
>
  {#if memberId}<input type="hidden" name="memberId" value={memberId} />{/if}

  {#each fields as field (field)}
    {@const issue = failure?.issues[field]}
    <fieldset class="p-fieldset profile-field" class:invalid={!!issue}>
      <legend class="p-label">{WITHDRAWN_FIELD_LABELS[field]}</legend>
      <div class="source-options">
        <label class="p-check">
          <input
            type="radio"
            name={`${field}.source`}
            value="hidden"
            bind:group={draft[field].source}
          />
          {field === "name" ? "숨김 (탈퇴 회원)" : "비공개"}
        </label>
        {#if linkable(field)}
          <label class="p-check">
            <input
              type="radio"
              name={`${field}.source`}
              value="member"
              bind:group={draft[field].source}
            />
            회원 정보 사용
            <span class="linked-value" class:missing={!linkedText(field)}>
              {linkedText(field) ?? "회원 정보에 없음"}
            </span>
          </label>
        {/if}
        <label class="p-check">
          <input
            type="radio"
            name={`${field}.source`}
            value="custom"
            bind:group={draft[field].source}
          />
          {withdrawn ? "표시" : "직접 입력"}
        </label>
      </div>

      {#if draft[field].source === "custom"}
        {#if field === "bio"}
          <textarea
            class="p-textarea"
            name="bio.value"
            rows="3"
            maxlength={MAX_LENGTH.bio}
            placeholder={INPUT_HINT.bio}
            aria-label="근황"
            bind:value={draft[field].value}></textarea>
          <span class="counter">{draft.bio.value.length}/{MAX_LENGTH.bio}</span>
        {:else}
          <input
            class="p-input"
            name={`${field}.value`}
            type={field === "email" ? "email" : "text"}
            inputmode={field === "cohort" ? "numeric" : undefined}
            maxlength={MAX_LENGTH[field]}
            placeholder={INPUT_HINT[field]}
            aria-label={WITHDRAWN_FIELD_LABELS[field]}
            bind:value={draft[field].value}
          />
        {/if}
      {/if}
      {#if issue}<p class="p-error field-error" role="alert">{issue}</p>{/if}
    </fieldset>
  {/each}

  <section class="preview" aria-label="공개 미리보기">
    <p class="preview-label">공개 미리보기</p>
    {#if preview.name}<p class="name">{preview.name}</p>{/if}
    {#if preview.line || preview.email || preview.bio}
      {#if preview.line}<p>{preview.line}</p>{/if}
      {#if preview.email}<p class="mono">{preview.email}</p>{/if}
      {#if preview.bio}<p class="bio">{preview.bio}</p>{/if}
    {:else}
      <p class="muted">
        {withdrawn
          ? "직위와 이름 자리만 남습니다."
          : "이름과 직위만 공개됩니다."}
      </p>
    {/if}
  </section>

  <div class="p-form-actions">
    <button class="p-btn p-btn--primary" disabled={saving}>
      {saving ? "저장 중…" : "저장"}
    </button>
  </div>
</form>

<style>
  .profile-editor {
    display: grid;
    gap: 0;
  }
  .profile-field {
    display: grid;
    gap: 6px;
    padding: 18px 0;
    border-top: 1px solid var(--rule);
  }
  .profile-field:first-of-type {
    border-top: 0;
    padding-top: 0;
  }
  .profile-field.invalid {
    padding-left: 12px;
    border-left: 2px solid var(--danger-ink);
  }
  .source-options {
    display: flex;
    flex-wrap: wrap;
    gap: 0 24px;
  }
  .p-check {
    flex-wrap: wrap;
    align-items: center;
  }
  .p-check input {
    margin-top: 0 !important;
  }
  .linked-value {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
    overflow-wrap: anywhere;
  }
  .linked-value.missing {
    font-style: italic;
  }
  .counter {
    justify-self: end;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .field-error {
    margin: 0;
  }
  .preview {
    margin: 4px 0 24px;
    padding: 14px 16px;
    border: 1px dashed var(--rule-button);
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--ink-2);
  }
  .preview p {
    margin: 4px 0 0;
  }
  .preview .preview-label {
    margin: 0 0 6px;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    letter-spacing: 0.06em;
    color: var(--meta);
  }
  .preview .name {
    font-family: var(--font-serif);
    font-size: 1rem;
    font-weight: 600;
    color: var(--ink);
  }
  .preview .mono {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  .preview .bio {
    white-space: pre-line;
    color: var(--ink-3);
  }
  .preview .muted {
    color: var(--meta);
  }
  @media (max-width: 500px) {
    .source-options {
      flex-direction: column;
    }
  }
</style>
