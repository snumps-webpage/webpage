<script lang="ts">
  import ManuscriptHeader from "$lib/components/ManuscriptHeader.svelte";
  import AdminSectionNav from "$lib/components/admin/AdminSectionNav.svelte";
  import { MANUSCRIPT } from "$lib/constants";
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
<article class="paper-document">
  <ManuscriptHeader
    title="외부 연사 명단"
    subtitle="Invited speakers"
    figure={MANUSCRIPT.FIGURES.ADMIN_SEMINARS}
  />
  <AdminSectionNav />
  <p class="help">
    세미나 신청이 승인되면 그 신청의 외부 연사가 이 명단에 오릅니다. 여기서
    고쳐도 이미 열린 세미나의 표시(이름·소속)는 바뀌지 않습니다. 회원은 신청할
    때 이름·소속으로만 검색할 수 있습니다.
  </p>
  {#if form && "operation" in form && form.operation === "updated"}
    <p class="notice" role="status">연사 정보를 저장했습니다.</p>
  {:else if form && "operation" in form && form.operation === "deleted"}
    <p class="notice" role="status">명단에서 지웠습니다.</p>
  {:else if form && "error" in form && form.error}
    <p class="notice" role="alert">저장하지 못했습니다. ({form.error})</p>
  {/if}

  <label class="search"
    >검색 <input
      type="search"
      bind:value={query}
      placeholder="이름, 소속"
    /></label
  >
  <p class="count">{visible.length} / {data.speakers.length}</p>

  {#each visible as speaker (speaker.id)}
    {@const issues = issuesFor(speaker.id)}
    <details class="panel" open={Object.keys(issues).length > 0}>
      <summary
        ><strong>{speaker.name}</strong>
        <span>{speaker.affiliation}</span>
        <small>세미나 {speaker.seminarCount}건</small></summary
      >
      <form method="POST" action="?/update" class="speaker-form">
        <input type="hidden" name="id" value={speaker.id} />
        <label
          >이름 <input
            name="name"
            value={speaker.name}
            required
            maxlength={SPEAKER_LIMITS.name}
          />{#if issues.name}<small>{issues.name}</small>{/if}</label
        >
        <label
          >소속·직함 <input
            name="affiliation"
            value={speaker.affiliation}
            maxlength={SPEAKER_LIMITS.affiliation}
          /></label
        >
        <label
          >연락 이메일 <input
            type="email"
            name="email"
            value={speaker.email}
            maxlength={SPEAKER_LIMITS.email}
          />{#if issues.email}<small>{issues.email}</small>{/if}</label
        >
        <label class="wide"
          >약력 <textarea name="bio" rows="3" maxlength={SPEAKER_LIMITS.bio}
            >{speaker.bio}</textarea
          ></label
        >
        <button class="paper-btn" type="submit">저장</button>
      </form>
      <form
        method="POST"
        action="?/delete"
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
        <button class="paper-btn small" type="submit">명단에서 삭제</button>
      </form>
    </details>
  {:else}
    <p class="help">
      {data.speakers.length
        ? "검색 조건에 맞는 연사가 없습니다."
        : "아직 등록된 외부 연사가 없습니다."}
    </p>
  {/each}
</article>

<style>
  .help,
  .count {
    color: var(--latex-muted);
    font-size: 0.85rem;
  }
  .notice {
    padding: 0.6rem 0.8rem;
    border-left: 4px solid var(--latex-accent);
  }
  .search {
    display: grid;
    gap: 0.3rem;
    max-width: 24rem;
  }
  .panel {
    border: 1px solid var(--latex-rule);
    padding: 0.6rem 0.8rem;
    margin-bottom: 0.6rem;
  }
  summary {
    display: flex;
    gap: 0.6rem;
    align-items: baseline;
    cursor: pointer;
  }
  summary small {
    margin-left: auto;
    color: var(--latex-muted);
  }
  .speaker-form {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.6rem;
    margin: 0.8rem 0;
  }
  .speaker-form label {
    display: grid;
    gap: 0.25rem;
    font-size: 0.8rem;
  }
  .speaker-form .wide {
    grid-column: 1 / -1;
  }
  .speaker-form small {
    color: var(--latex-accent);
  }
  input,
  textarea {
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--latex-rule);
    background: var(--latex-bg);
    color: var(--latex-text);
    font-family: var(--font-body);
  }
  @media (max-width: 620px) {
    .speaker-form {
      grid-template-columns: 1fr;
    }
  }
</style>
