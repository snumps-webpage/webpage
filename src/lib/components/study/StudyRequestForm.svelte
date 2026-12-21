<script lang="ts">
  import { enhance } from "$app/forms";
  import { actionErrorText } from "$lib/domain/api";
  import { tick, untrack } from "svelte";
  import type { StudyRequestFormIssues } from "$lib/domain/studies";
  import Field from "$lib/components/paper/Field.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";

  interface Props {
    defaultSemester: string;
    onSubmitted: () => void;
  }

  let { defaultSemester, onSubmitted }: Props = $props();
  let title = $state("");
  let textbook = $state("");
  let description = $state("");
  let semester = $state(untrack(() => defaultSemester));
  let issues = $state<StudyRequestFormIssues>({});
  let processing = $state(false);
  let formElement = $state<HTMLFormElement>();

  function clearIssue(field: keyof StudyRequestFormIssues) {
    if (!issues[field]) return;
    const next = { ...issues };
    delete next[field];
    issues = next;
  }
</script>

<form
  class="study-request-form"
  bind:this={formElement}
  method="POST"
  action="?/submit"
  use:enhance={() => {
    processing = true;
    issues = {};
    return async ({ result, update }) => {
      processing = false;
      if (result.type === "success") {
        await update();
        onSubmitted();
        title = "";
        textbook = "";
        description = "";
        return;
      }
      if (result.type === "failure") {
        const data = result.data as {
          issues?: StudyRequestFormIssues;
          error?: string;
          message?: string;
        };
        issues = data.issues ?? {
          _form: actionErrorText(data, "스터디 신청을 제출하지 못했습니다."),
        };
        await tick();
        formElement
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus();
        return;
      }
      issues = { _form: "스터디 신청을 제출하지 못했습니다." };
    };
  }}
>
  {#if issues._form}
    <Notice tone="error" role="alert"><p>{issues._form}</p></Notice>
  {/if}

  <Field label="스터디 이름" id="study-title" required error={issues.title}>
    {#snippet control(a)}
      <input
        class="p-input"
        id={a.id}
        name="title"
        maxlength="120"
        bind:value={title}
        oninput={() => clearIssue("title")}
        aria-invalid={a.invalid}
        aria-describedby={a.describedBy}
        placeholder="예: 범주론 입문 읽기 모임"
      />
    {/snippet}
  </Field>

  <div class="form-row">
    <Field
      label="교재 또는 자료"
      id="study-textbook"
      required
      error={issues.textbook}
    >
      {#snippet control(a)}
        <input
          class="p-input"
          id={a.id}
          name="textbook"
          maxlength="240"
          bind:value={textbook}
          oninput={() => clearIssue("textbook")}
          aria-invalid={a.invalid}
          aria-describedby={a.describedBy}
          placeholder="책, 논문, 강의노트 등"
        />
      {/snippet}
    </Field>

    <Field label="학기" id="study-semester" required error={issues.semester}>
      {#snippet control(a)}
        <input
          class="p-input"
          id={a.id}
          name="semester"
          maxlength="4"
          bind:value={semester}
          oninput={() => clearIssue("semester")}
          aria-invalid={a.invalid}
          aria-describedby={a.describedBy}
          placeholder="26-2"
        />
      {/snippet}
    </Field>
  </div>

  <Field
    label="진행 내용"
    id="study-description"
    required
    error={issues.description}
    hint="일정은 신청 단계에서 정하지 않습니다. 승인 후 실제 모임이 시작될 때 회차를 만듭니다."
  >
    {#snippet control(a)}
      <textarea
        class="p-textarea"
        id={a.id}
        name="description"
        rows="7"
        maxlength="2400"
        bind:value={description}
        oninput={() => clearIssue("description")}
        aria-invalid={a.invalid}
        aria-describedby={a.describedBy}
        placeholder="무엇을 공부하고 어떤 방식으로 진행할지 적어 주세요."
      ></textarea>
    {/snippet}
  </Field>

  <Notice title="제출 이후">
    운영진 승인 시 신청자가 주최자로 지정되고 모집 상태로 개설됩니다. 승인
    전에는 신청을 철회할 수 있습니다.
  </Notice>

  <div class="p-form-actions">
    <a href="/study" class="p-btn">목록으로</a>
    <button class="p-btn p-btn--primary" disabled={processing}>
      {processing ? "제출 중…" : "스터디 개설 신청"}
    </button>
  </div>
</form>

<style>
  .study-request-form {
    display: grid;
    gap: 20px;
  }

  .form-row {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 0.7fr);
    gap: 20px;
  }

  @media (max-width: 640px) {
    .form-row {
      grid-template-columns: 1fr;
    }
  }
</style>
