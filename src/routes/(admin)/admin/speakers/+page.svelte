<script lang="ts">
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import { SPEAKER_LIMITS } from "$lib/domain/speakers";

  let { data, form } = $props();
  let query = $state("");
  const searchable = $derived(
    data.speakers.map((s) => ({
      speaker: s,
      text: `${s.name}\n${s.affiliation}`.toLocaleLowerCase("ko-KR"),
    })),
  );
  const visible = $derived.by(() => {
    const q = query.trim().toLocaleLowerCase("ko-KR");
    return q
      ? searchable.filter((r) => r.text.includes(q)).map((r) => r.speaker)
      : data.speakers;
  });
  const issuesFor = (id: string): Record<string, string> =>
    form && "id" in form && form.id === id && "issues" in form
      ? ((form.issues as Record<string, string>) ?? {})
      : {};
</script>

<svelte:head><title>외부 연사 명단 · SNUMPS 관리자</title></svelte:head>
<article>
  <PageHead
    title="외부 연사 명단"
    meta="관리 · 세미나 · {data.speakers.length}명"
  >
    {#snippet lead()}
      <p>
        세미나 신청이 승인되면 그 신청의 외부 연사가 이 명단에 오릅니다. 여기서
        고쳐도 이미 열린 세미나의 표시(이름·소속)는 바뀌지 않습니다. 회원은
        신청할 때 이름·소속으로만 검색할 수 있습니다.
      </p>
    {/snippet}
  </PageHead>

  <div class="p-body">
    {#if form && "operation" in form && form.operation === "updated"}
      <Notice tone="success" role="status" class="speakers-result"
        >연사 정보를 저장했습니다.</Notice
      >
    {:else if form && "operation" in form && form.operation === "deleted"}
      <Notice tone="success" role="status" class="speakers-result"
        >명단에서 지웠습니다.</Notice
      >
    {:else if form && "error" in form && form.error}
      <Notice tone="error" role="alert" class="speakers-result"
        >저장하지 못했습니다. ({form.error})</Notice
      >
    {/if}

    <div class="p-toolbar">
      <label class="p-control search"
        ><span class="p-label">검색</span>
        <input
          class="p-input"
          type="search"
          bind:value={query}
          placeholder="이름, 소속"
        />
      </label>
      <p class="p-count">{visible.length} / {data.speakers.length}</p>
    </div>

    <div class="speaker-list">
      {#each visible as speaker (speaker.id)}
        {@const issues = issuesFor(speaker.id)}
        <details class="speaker" open={Object.keys(issues).length > 0}>
          <summary
            ><strong>{speaker.name}</strong>
            <span>{speaker.affiliation}</span>
            <small class="p-mono">세미나 {speaker.seminarCount}건</small
            ></summary
          >
          <div class="speaker-body">
            <form method="POST" action="?/update" class="speaker-form">
              <input type="hidden" name="id" value={speaker.id} />
              <label class="p-control"
                ><span class="p-label">이름</span>
                <input
                  class="p-input p-input--sm"
                  name="name"
                  value={speaker.name}
                  required
                  maxlength={SPEAKER_LIMITS.name}
                />{#if issues.name}<small class="p-error">{issues.name}</small
                  >{/if}</label
              >
              <label class="p-control"
                ><span class="p-label">소속·직함</span>
                <input
                  class="p-input p-input--sm"
                  name="affiliation"
                  value={speaker.affiliation}
                  maxlength={SPEAKER_LIMITS.affiliation}
                /></label
              >
              <label class="p-control"
                ><span class="p-label">연락 이메일</span>
                <input
                  class="p-input p-input--sm"
                  type="email"
                  name="email"
                  value={speaker.email}
                  maxlength={SPEAKER_LIMITS.email}
                />{#if issues.email}<small class="p-error">{issues.email}</small
                  >{/if}</label
              >
              <label class="p-control wide"
                ><span class="p-label">약력</span>
                <textarea
                  class="p-textarea"
                  name="bio"
                  rows="3"
                  maxlength={SPEAKER_LIMITS.bio}>{speaker.bio}</textarea
                ></label
              >
              <div class="wide">
                <button class="p-btn p-btn--primary p-btn--sm" type="submit"
                  >저장</button
                >
              </div>
            </form>
            <form
              method="POST"
              action="?/delete"
              class="delete-form"
              onsubmit={(event) => {
                if (
                  !confirm(
                    `'${speaker.name}'을(를) 명단에서 지울까요? 지난 세미나의 표시는 그대로 남습니다.`,
                  )
                )
                  event.preventDefault();
              }}
            >
              <input type="hidden" name="id" value={speaker.id} />
              <button class="p-btn p-btn--danger p-btn--sm" type="submit"
                >명단에서 삭제</button
              >
            </form>
          </div>
        </details>
      {:else}
        <p class="p-empty">
          {data.speakers.length
            ? "검색 조건에 맞는 연사가 없습니다."
            : "아직 등록된 외부 연사가 없습니다."}
        </p>
      {/each}
    </div>
  </div>
</article>

<style>
  :global(.speakers-result) {
    margin-bottom: 16px !important;
  }
  .search {
    flex: 1 1 18rem;
    max-width: 24rem;
  }
  .p-toolbar .p-count {
    margin: 0;
  }
  .speaker-list {
    border-top: 2px solid var(--rule-strong);
    border-bottom: 2px solid var(--rule-strong);
  }
  .speaker-list > .p-empty {
    border: 0;
  }
  .speaker + .speaker {
    border-top: 1px solid var(--rule);
  }
  summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 12px;
    min-height: var(--touch);
    padding: 12px 0;
    cursor: pointer;
  }
  summary strong {
    font-family: var(--font-serif);
    font-weight: 600;
  }
  summary span {
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--ink-2);
  }
  summary small {
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--meta);
  }
  .speaker-body {
    display: grid;
    gap: 12px;
    padding-bottom: 20px;
  }
  .speaker-form {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    gap: 12px 16px;
  }
  .speaker-form .wide {
    grid-column: 1 / -1;
  }
  .delete-form {
    display: flex;
    justify-content: flex-end;
    padding-top: 12px;
    border-top: 1px solid var(--rule-row);
  }
</style>
