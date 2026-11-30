<script lang="ts">
  import { untrack } from "svelte";
  import PersonSearch, { type PersonHit } from "./PersonSearch.svelte";
  import { SPEAKER_LIMITS, type ExternalSpeaker } from "$lib/domain/speakers";

  export interface PresenterChip {
    id: string;
    name: string;
    detail: string;
    email: string;
  }

  export interface SpeakerValues {
    presenters: PresenterChip[];
    externals: ExternalSpeaker[];
  }

  /**
   * 세미나 연사 입력 — 회원 발표자와 외부 연사 (D-000276~279, D-000283~285).
   * 신청 폼과 관리자 기록 편집기가 같은 필드 이름으로 보낸다
   * (domain/speakers.ts speakerSetFromFormData).
   *
   * 받은 값은 첫 렌더의 시작값이다. 입력 중 상태는 이 컴포넌트가 갖고, 바뀔
   * 때마다 `onchange`로 알린다(포스터 문구·오류 지우기에 쓴다).
   */
  let {
    presenters: initialPresenters = [],
    externals: initialExternals = [],
    issues = {},
    showBio = true,
    onchange,
  }: {
    presenters?: PresenterChip[];
    externals?: ExternalSpeaker[];
    issues?: {
      presenterIds?: string;
      presenterEmails?: string;
      externalSpeakers?: string;
    };
    showBio?: boolean;
    onchange?: (values: SpeakerValues) => void;
  } = $props();

  let presenters = $state(
    untrack(() => initialPresenters.map((p) => ({ ...p }))),
  );
  let externals = $state(
    untrack(() => initialExternals.map((s) => ({ ...s }))),
  );

  const notify = () => onchange?.({ presenters, externals });

  const presenterIds = $derived(presenters.map((p) => p.id));
  const listedIds = $derived(
    externals.flatMap((s) => (s.speakerId ? [s.speakerId] : [])),
  );

  function addPresenter(hit: PersonHit) {
    presenters.push({
      id: hit.id,
      name: hit.name,
      detail: hit.detail,
      email: "",
    });
    notify();
  }

  function removePresenter(id: string) {
    presenters = presenters.filter((p) => p.id !== id);
    notify();
  }

  function addExternal(hit?: PersonHit) {
    externals = [
      ...externals,
      {
        speakerId: hit?.id ?? null,
        name: hit?.name ?? "",
        affiliation: hit?.detail ?? "",
        // 명단의 이메일·약력은 신청 화면에 보내지 않는다(D-000290). 비워 두면
        // 승인 때 명단 값으로 채워진다.
        bio: "",
        email: "",
      },
    ];
    notify();
  }

  function removeExternal(index: number) {
    externals = externals.filter((_, i) => i !== index);
    notify();
  }

  const invalid = $derived(
    !!(
      issues.presenterIds ||
      issues.presenterEmails ||
      issues.externalSpeakers
    ),
  );
</script>

<div class="speaker-fields" class:invalid>
  <input type="hidden" name="speakersSent" value="1" />
  <input type="hidden" name="presenterIds" value={presenterIds.join(",")} />

  <fieldset class="group">
    <legend class="paper-label">회원 발표자</legend>
    {#if presenters.length === 0}
      <p class="paper-hint">
        외부 연사만 발표하면 비워 둘 수 있습니다. 이때 출석 관리는 신청자가
        맡습니다.
      </p>
    {/if}
    {#each presenters as presenter (presenter.id)}
      <div class="row">
        <input
          type="hidden"
          name={`presenterName:${presenter.id}`}
          value={presenter.name}
        />
        <span class="who"
          ><strong>{presenter.name}</strong>{#if presenter.detail}<small
              >{presenter.detail}</small
            >{/if}</span
        >
        <input
          type="email"
          name={`presenterEmail:${presenter.id}`}
          bind:value={presenter.email}
          maxlength={SPEAKER_LIMITS.email}
          placeholder="연락 이메일 (선택, 공지 메일에 표시)"
          aria-label={`${presenter.name} 연락 이메일`}
        />
        <button
          type="button"
          class="remove-btn"
          onclick={() => removePresenter(presenter.id)}
          aria-label={`${presenter.name} 발표자 제거`}>×</button
        >
      </div>
    {/each}
    {#if presenters.length < SPEAKER_LIMITS.members}
      <PersonSearch
        kind="member"
        label="회원 발표자 검색"
        placeholder="회원 이름 또는 학과로 검색"
        exclude={presenterIds}
        onpick={addPresenter}
      />
    {/if}
  </fieldset>

  <fieldset class="group">
    <legend class="paper-label">외부 연사 (초청)</legend>
    {#each externals as speaker, index (index)}
      <div class="external">
        <input
          type="hidden"
          name="externalSpeakerId"
          value={speaker.speakerId ?? ""}
        />
        <div class="external-grid">
          <label
            ><span>이름 *</span><input
              name="externalSpeakerName"
              bind:value={speaker.name}
              oninput={notify}
              maxlength={SPEAKER_LIMITS.name}
              required
            /></label
          >
          <label
            ><span>소속·직함</span><input
              name="externalSpeakerAffiliation"
              bind:value={speaker.affiliation}
              maxlength={SPEAKER_LIMITS.affiliation}
              placeholder="예: KAIST 수리과학과 교수"
            /></label
          >
          <label
            ><span>연락 이메일</span><input
              type="email"
              name="externalSpeakerEmail"
              bind:value={speaker.email}
              maxlength={SPEAKER_LIMITS.email}
              placeholder={speaker.speakerId
                ? "비우면 명단의 주소를 씁니다"
                : "선택, 공지 메일에 표시"}
            /></label
          >
          {#if showBio}
            <label class="wide"
              ><span>약력</span><textarea
                name="externalSpeakerBio"
                rows="2"
                bind:value={speaker.bio}
                maxlength={SPEAKER_LIMITS.bio}
                placeholder={speaker.speakerId
                  ? "비우면 명단의 약력을 씁니다"
                  : "선택, 아카이브와 공지 메일의 초청 연사 소개"}
              ></textarea></label
            >
          {:else}
            <input
              type="hidden"
              name="externalSpeakerBio"
              value={speaker.bio}
            />
          {/if}
        </div>
        <button
          type="button"
          class="paper-btn small"
          onclick={() => removeExternal(index)}>이 연사 제거</button
        >
      </div>
    {/each}
    {#if externals.length < SPEAKER_LIMITS.externals}
      <div class="external-actions">
        <PersonSearch
          kind="speaker"
          label="외부 연사 명단 검색"
          placeholder="이전에 초청한 연사 검색 (이름·소속)"
          exclude={listedIds}
          onpick={(hit) => addExternal(hit)}
        />
        <button
          type="button"
          class="paper-btn small"
          onclick={() => addExternal()}>새 외부 연사 입력</button
        >
      </div>
    {/if}
  </fieldset>

  {#each [issues.presenterIds, issues.presenterEmails, issues.externalSpeakers].filter(Boolean) as message (message)}
    <p class="field-error" role="alert">{message}</p>
  {/each}
</div>

<style>
  .speaker-fields {
    display: grid;
    gap: 1rem;
  }

  .speaker-fields.invalid {
    border-left: 4px solid var(--latex-accent);
    padding-left: 0.6rem;
  }

  .group {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .row {
    display: grid;
    grid-template-columns: minmax(8rem, 12rem) 1fr auto;
    gap: 0.5rem;
    align-items: center;
  }

  .who {
    display: grid;
  }

  .who small {
    font-size: 0.7rem;
    opacity: 0.8;
  }

  .row input,
  .external input,
  .external textarea {
    width: 100%;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--latex-rule);
    background: var(--latex-bg);
    color: var(--latex-text);
    font-family: var(--font-body);
  }

  .remove-btn {
    border: 0;
    background: transparent;
    color: inherit;
    font-size: 1.1rem;
    cursor: pointer;
  }

  .external {
    display: grid;
    gap: 0.5rem;
    padding: 0.7rem;
    border: 1px dashed var(--latex-rule);
  }

  .external-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .external-grid label {
    display: grid;
    gap: 0.2rem;
    font-size: 0.78rem;
  }

  .external-grid .wide {
    grid-column: 1 / -1;
  }

  .external-actions {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.5rem;
    align-items: start;
  }

  .field-error {
    margin: 0;
    color: var(--latex-accent);
    font-size: 0.8rem;
    font-weight: 600;
  }

  @media (max-width: 620px) {
    .row,
    .external-grid,
    .external-actions {
      grid-template-columns: 1fr;
    }
  }
</style>
