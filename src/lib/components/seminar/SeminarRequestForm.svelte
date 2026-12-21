<script lang="ts">
  import { enhance } from "$app/forms";
  import { tick, untrack } from "svelte";
  import SeminarPosterSection from "$lib/components/poster/SeminarPosterSection.svelte";
  import SpeakerFields, {
    type PresenterChip,
  } from "$lib/components/seminar/SpeakerFields.svelte";
  import Skeleton from "$lib/components/Skeleton.svelte";
  import SuccessScreen from "$lib/components/SuccessScreen.svelte";
  import Field from "$lib/components/paper/Field.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import type {
    SeminarFormIssues,
    SeminarKind,
    SeminarRequestField,
    SeminarRequestFormValues,
  } from "$lib/domain/seminars";
  import { speakerShortLine, type ExternalSpeaker } from "$lib/domain/speakers";

  interface ActionState {
    success?: boolean;
    operation?: "requestSubmitted" | "requestUpdated" | "requestWithdrawn";
    error?: string;
    issues?: SeminarFormIssues;
    values?: Partial<SeminarRequestFormValues>;
  }

  interface Props {
    mode: "create" | "edit";
    initialValues?: Partial<SeminarRequestFormValues>;
    initialPresenters?: PresenterChip[];
    initialExternals?: ExternalSpeaker[];
    /** 현재 학기 활동월 선택지 (서버 계산 — 방학 제외) */
    timingOptions?: string[];
    form?: ActionState | null;
  }

  let {
    mode,
    initialValues = {},
    initialPresenters = [],
    initialExternals = [],
    timingOptions = [],
    form = null,
  }: Props = $props();

  // 첫 렌더의 값만 쓴다. 거절된 제출(JS 없이 다시 그린 페이지)이면 제출한
  // 값이 저장값보다 앞선다. JS가 있으면 enhance가 이 컴포넌트를 유지하므로
  // 화면 상태가 그대로 남는다.
  const { startingValues, startingPresenters, startingExternals } = untrack(
    () => {
      const submitted = form?.values;
      const values = { ...initialValues, ...(submitted ?? {}) };
      return {
        startingValues: values,
        startingPresenters: submitted?.presenterIds
          ? submitted.presenterIds.map((id) => ({
              id,
              name: submitted.presenterNames?.[id] ?? id,
              detail: "",
              email: submitted.presenterEmails?.[id] ?? "",
            }))
          : initialPresenters,
        startingExternals: submitted?.externalSpeakers ?? initialExternals,
      };
    },
  );

  let kind = $state<SeminarKind | "">(startingValues.kind ?? "");
  let title = $state(startingValues.title ?? "");
  let description = $state(startingValues.description ?? "");
  let prerequisites = $state(startingValues.prerequisites ?? "");
  let duration = $state(startingValues.duration ?? "");
  let preferredTiming = $state(startingValues.preferredTiming ?? "");
  let attachmentUrl = $state(startingValues.attachmentUrl ?? "");
  // 포스터 미리보기용 연사 이름 — 입력 상태는 SpeakerFields가 갖는다.
  let posterSpeakers = $state({
    members: startingPresenters.map((p) => p.name),
    externals: startingExternals,
  });
  let processing = $state(false);
  let posterUploading = $state(false);
  let formElement = $state<HTMLFormElement>();

  let clearedIssueFields = $state<SeminarRequestField[]>([]);
  let issues = $derived(
    Object.fromEntries(
      Object.entries(form?.issues ?? {}).filter(
        ([field]) => !clearedIssueFields.includes(field as SeminarRequestField),
      ),
    ) as SeminarFormIssues,
  );

  function clearSpeakerIssues() {
    clearIssue("presenterIds");
    clearIssue("presenterEmails");
    clearIssue("externalSpeakers");
  }

  function clearIssue(field: keyof SeminarFormIssues) {
    if (!issues[field] || clearedIssueFields.includes(field)) return;
    clearedIssueFields = [...clearedIssueFields, field];
  }

  function actionErrorMessage(code: string | undefined) {
    switch (code) {
      case undefined:
      case "VALIDATION_FAILED":
        return null;
      case "NOT_FOUND":
        return "신청을 찾을 수 없습니다.";
      case "FORBIDDEN":
        return "이 신청을 수정할 권한이 없습니다.";
      case "CONFLICT":
        return "신청 상태가 이미 변경되었습니다. 페이지를 새로고침해 주세요.";
      case "WRITE_CONFLICT":
        return "동시에 다른 변경이 저장되었습니다. 다시 시도해 주세요.";
      default:
        return "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
    }
  }

  let formError = $derived(issues._form ?? actionErrorMessage(form?.error));

  const isEdit = untrack(() => mode === "edit");
  const submitLabel = isEdit ? "수정 사항 저장" : "개설 신청 제출";
  const successTitle = $derived(
    form?.operation === "requestWithdrawn"
      ? "세미나 신청을 철회했습니다."
      : isEdit
        ? "신청 정보가 수정되었습니다."
        : "세미나 신청이 접수되었습니다.",
  );
  const successDescription = $derived(
    form?.operation === "requestWithdrawn"
      ? "철회된 신청은 더 이상 관리자 심사 목록에 표시되지 않습니다."
      : isEdit
        ? "수정된 원고를 기준으로 관리자 검토가 이어집니다."
        : "승인 결과는 이메일로 안내되며, 일정은 승인 후 운영진과 조율합니다.",
  );
</script>

{#if form?.success}
  <SuccessScreen
    title={successTitle}
    description={successDescription}
    buttonLabel="대시보드로 돌아가기"
  />
{:else}
  {#if processing}
    <div class="processing" aria-live="polite">
      <Skeleton height="240px" />
      <div class="processing-overlay">
        <span class="spinner" aria-hidden="true"></span>
        <p>
          {isEdit
            ? "수정 원고를 제출하고 있습니다."
            : "신청 원고를 제출하고 있습니다."}
        </p>
        <span class="p-hint">잠시만 기다려 주세요.</span>
      </div>
    </div>
  {/if}
  <form
    bind:this={formElement}
    class="p-form"
    hidden={processing}
    method="POST"
    action={isEdit ? "?/update" : undefined}
    use:enhance={({ cancel }) => {
      if (posterUploading) {
        cancel();
        return;
      }
      clearedIssueFields = [];
      processing = true;
      return async ({ update }) => {
        await update({ reset: false });
        processing = false;
        await tick();
        formElement
          ?.querySelector<HTMLElement>(
            '.kind-fieldset.invalid input, input[aria-invalid="true"], textarea[aria-invalid="true"], .speaker-fields.invalid input:not([type="hidden"])',
          )
          ?.focus();
      };
    }}
  >
    {#if formError}
      <Notice tone="error" role="alert" class="form-error"
        ><p>{formError}</p></Notice
      >
    {/if}

    <section class="p-form-section" aria-labelledby="sr-kind">
      <div class="section-head">
        <SectionHeading number="§1" id="sr-kind" size="md"
          >운영 방식</SectionHeading
        >
        <p class="p-hint section-note">신청 한 건은 발표 한 건을 의미합니다.</p>
      </div>

      <fieldset
        class="p-fieldset kind-fieldset"
        aria-describedby={issues.kind ? "kind-error" : "kind-hint"}
        class:invalid={!!issues.kind}
      >
        <legend class="p-label"
          >세미나 구분 <span class="req" aria-hidden="true">*</span></legend
        >
        <div class="p-choices">
          <label class="p-choice">
            <input
              type="radio"
              name="kind"
              value="regular"
              bind:group={kind}
              onchange={() => clearIssue("kind")}
            />
            <span>
              <strong>정기 세미나</strong>
              <small>학기 초 모집 후 운영진이 정기 슬롯에 배치합니다.</small>
            </span>
          </label>
          <label class="p-choice">
            <input
              type="radio"
              name="kind"
              value="irregular"
              bind:group={kind}
              onchange={() => clearIssue("kind")}
            />
            <span>
              <strong>비정기 세미나</strong>
              <small
                >주제를 먼저 승인하고 발표자와 일정을 따로 조율합니다.</small
              >
            </span>
          </label>
        </div>
        {#if issues.kind}
          <p class="p-error" id="kind-error">{issues.kind}</p>
        {:else}
          <p class="p-hint" id="kind-hint">
            신청 단계에서는 날짜를 입력하지 않습니다.
          </p>
        {/if}
      </fieldset>
    </section>

    <section class="p-form-section" aria-labelledby="sr-abstract">
      <SectionHeading number="§2" id="sr-abstract" size="md"
        >세미나 원고</SectionHeading
      >

      <Field label="세미나 주제" id="title" required error={issues.title}>
        {#snippet control(a)}
          <input
            class="p-input"
            type="text"
            id={a.id}
            name="title"
            bind:value={title}
            oninput={() => clearIssue("title")}
            maxlength="120"
            aria-invalid={a.invalid}
            aria-describedby={a.describedBy}
            placeholder="예: 대수위상수학의 기본군과 피복공간"
          />
        {/snippet}
      </Field>

      <Field
        label="세미나 설명"
        id="description"
        required
        error={issues.description}
      >
        {#snippet control(a)}
          <textarea
            class="p-textarea"
            id={a.id}
            name="description"
            bind:value={description}
            oninput={() => clearIssue("description")}
            rows="5"
            maxlength="4000"
            aria-invalid={a.invalid}
            aria-describedby={a.describedBy}
            placeholder="다룰 내용과 세미나의 목적을 적어 주세요."></textarea>
        {/snippet}
      </Field>

      <Field label="선수 지식" id="prerequisites" error={issues.prerequisites}>
        {#snippet control(a)}
          <textarea
            class="p-textarea"
            id={a.id}
            name="prerequisites"
            bind:value={prerequisites}
            oninput={() => clearIssue("prerequisites")}
            rows="3"
            maxlength="2000"
            aria-invalid={a.invalid}
            aria-describedby={a.describedBy}
            placeholder="필요한 배경 지식이 없다면 비워 두어도 됩니다."
          ></textarea>
        {/snippet}
      </Field>
    </section>

    <section class="p-form-section" aria-labelledby="sr-logistics">
      <SectionHeading number="§3" id="sr-logistics" size="md"
        >진행 정보</SectionHeading
      >

      <div class="p-form-grid">
        <Field
          label="예상 소요 시간"
          id="duration"
          required
          error={issues.duration}
          hint={issues.duration
            ? ""
            : "날짜·시간·장소는 승인 후 운영진과 조율합니다."}
        >
          {#snippet control(a)}
            <input
              class="p-input"
              type="text"
              id={a.id}
              name="duration"
              bind:value={duration}
              oninput={() => clearIssue("duration")}
              maxlength="80"
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
              placeholder="예: 90분"
            />
          {/snippet}
        </Field>

        <Field
          label="선호 세미나 시점"
          id="preferredTiming"
          hint="대략적인 선호 시점입니다. 구체 일정은 승인 후 조율합니다."
        >
          {#snippet control(a)}
            <select
              class="p-select"
              id={a.id}
              name="preferredTiming"
              aria-describedby={a.describedBy}
              bind:value={preferredTiming}
            >
              <option value="">선택 안 함</option>
              {#each timingOptions as opt (opt)}
                <option value={opt}>{opt}</option>
              {/each}
            </select>
          {/snippet}
        </Field>
      </div>

      <Field
        label="외부 첨부 URL"
        id="attachmentUrl"
        error={issues.attachmentUrl}
        hint={issues.attachmentUrl
          ? ""
          : "강의 자료나 계획서가 있다면 HTTPS 링크를 입력해 주세요."}
      >
        {#snippet control(a)}
          <input
            class="p-input"
            type="url"
            id={a.id}
            name="attachment"
            bind:value={attachmentUrl}
            oninput={() => clearIssue("attachmentUrl")}
            maxlength="2048"
            inputmode="url"
            aria-invalid={a.invalid}
            aria-describedby={a.describedBy}
            placeholder="https://drive.google.com/..."
          />
        {/snippet}
      </Field>
    </section>

    <section class="p-form-section" aria-labelledby="sr-presenters">
      <SectionHeading number="§4" id="sr-presenters" size="md"
        >발표자</SectionHeading
      >
      <SpeakerFields
        presenters={startingPresenters}
        externals={startingExternals}
        issues={{
          presenterIds: issues.presenterIds,
          presenterEmails: issues.presenterEmails,
          externalSpeakers: issues.externalSpeakers,
        }}
        onchange={({ presenters, externals }) => {
          posterSpeakers = {
            members: presenters.map((p) => p.name),
            externals: externals.map((e) => ({ ...e })),
          };
          clearSpeakerIssues();
        }}
      />
    </section>

    <section class="p-form-section" aria-labelledby="sr-poster">
      <SectionHeading number="§5" id="sr-poster" size="md"
        >포스터 미리보기</SectionHeading
      >
      <SeminarPosterSection
        bind:uploading={posterUploading}
        seminarTitle={title}
        seminarDescription={description}
        seminarPrerequisites={prerequisites}
        speakerLabel={speakerShortLine(posterSpeakers)}
      />
    </section>

    <div class="p-form-actions">
      <button
        class="p-btn p-btn--primary p-btn--lg primary"
        disabled={processing || posterUploading}>{submitLabel}</button
      >
      {#if isEdit}<a href="/" class="p-btn p-btn--lg">수정 취소</a>{/if}
    </div>
  </form>
{/if}

<style>
  form[hidden] {
    display: none;
  }
  :global(.form-error) {
    margin-bottom: 24px !important;
  }
  .req {
    color: var(--danger-ink);
  }
  .section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 16px;
  }
  .section-note {
    margin: 0;
  }
  .kind-fieldset.invalid .p-choice {
    border-color: var(--danger-ink);
  }
  .p-choice strong {
    font-weight: 600;
    color: var(--ink);
  }

  .processing {
    position: relative;
    padding: 20px 0;
    border-top: 2px solid var(--rule-strong);
  }
  .processing-overlay {
    position: absolute;
    inset: 20px 0 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    text-align: center;
  }
  .processing-overlay p {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 1.0625rem;
    font-weight: 600;
  }
  .spinner {
    width: 18px;
    height: 18px;
    border: 2px solid var(--ink);
    border-right-color: transparent;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
