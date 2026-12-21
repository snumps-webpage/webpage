<script lang="ts">
  import { enhance } from "$app/forms";
  import { goto, invalidateAll } from "$app/navigation";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  let { data } = $props();
  const term = $derived(data.term);
  const titles = $derived(data.titles);
  const assignments = $derived(data.assignments);
  const candidates = $derived(data.candidates);

  let selectedTitle = $state<string | null>(null);
  // 쓰기 가능한 $derived: term이 바뀌면 입력칸이 따라가고, 사용자가 직접 고칠 수도 있다.
  // $state + $effect 조합은 첫 렌더에서 빈 문자열을 한 번 보여준 뒤 덮었다.
  let termInput = $derived(term);
  let addingTitle = $state(false);
  let notice = $state<string | null>(null);
  let errorMessage = $state<string | null>(null);

  // 학기 빠른 선택: 전 학기 · 현재 · 다음 학기
  const termChips = $derived.by(() => {
    const [yy, half] = data.currentTerm.split("-").map(Number);
    const prev =
      half === 1 ? `${String(yy - 1).padStart(2, "0")}-2` : `${yy}-1`;
    const next =
      half === 1 ? `${yy}-2` : `${String(yy + 1).padStart(2, "0")}-1`;
    return [prev, data.currentTerm, next];
  });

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
          notice = message;
          errorMessage = null;
          addingTitle = false;
          await invalidateAll();
        } else {
          errorMessage = result.data?.message ?? "처리하지 못했습니다.";
          await update();
        }
      };
  }

  const grouped = $derived.by(() => {
    // 이 Map은 derived 안에서 새로 만들어져 반환되고 이후 변형되지 않는다 —
    // 소비처는 아래 {#each [...grouped.entries()]} 읽기뿐이고, 반응성은 derived
    // 재실행이 준다. SvelteMap은 이득 없이 반응형 프록시 비용만 붙는다.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const map = new Map<string, typeof assignments>();
    for (const a of assignments) {
      map.set(a.title, [...(map.get(a.title) ?? []), a]);
    }
    return map;
  });
</script>

<svelte:head><title>임원진 배정 · SNUMPS Admin</title></svelte:head>

<article class="exec-admin">
  <PageHead title="임원진 배정" meta="관리 · 임원진 · {term}">
    {#snippet lead()}
      <p>
        학기와 직위를 고른 뒤 회원 옆의 <strong>배정</strong>을 누르세요. 배정은
        회원 기록의 직책 이력(roles)에 저장되고 감사 로그에 남습니다. 임원 축은
        정규 학기(YY-1/YY-2) 단위입니다. 역대 회장·부회장이 공개할
        학과·학번·이메일·근황은
        <a href="/admin/executives/profiles">공개 프로필</a>에서 대신 입력할 수
        있습니다.
      </p>
    {/snippet}
  </PageHead>

  <div class="p-body p-sections">
    {#if notice || errorMessage}
      <div class="results">
        {#if notice}<p class="p-status p-status--success" role="status">
            {notice}
          </p>{/if}
        {#if errorMessage}<p class="p-status p-status--error" role="alert">
            {errorMessage}
          </p>{/if}
      </div>
    {/if}

    <section class="picker" aria-label="학기와 직위 선택">
      <div class="picker-row">
        <span class="p-label">학기</span>
        <div class="p-seg chips">
          {#each termChips as chip (chip)}
            <button
              type="button"
              class="chip"
              class:active={term === chip}
              aria-pressed={term === chip}
              onclick={() => goto(`?term=${chip}`, { keepFocus: true })}
              >{chip}{chip === data.currentTerm ? " (현재)" : ""}</button
            >
          {/each}
          <form
            class="term-free"
            onsubmit={(e) => {
              e.preventDefault();
              if (/^\d{2}-[12]$/.test(termInput))
                goto(`?term=${termInput}`, { keepFocus: true });
              else
                errorMessage = "학기는 YY-1 또는 YY-2 형식으로 입력해 주세요.";
            }}
          >
            <input
              class="p-input p-input--sm"
              type="text"
              bind:value={termInput}
              pattern={"\\d{2}-[12]"}
              aria-label="학기 직접 입력"
            />
            <button type="submit" class="p-btn p-btn--sm">이동</button>
          </form>
        </div>
      </div>

      <div class="picker-row">
        <span class="p-label">직위</span>
        <div class="p-seg chips">
          {#each titles as t (t.title)}
            <span class="title-chip-wrap">
              <button
                type="button"
                class="chip"
                class:active={selectedTitle === t.title}
                aria-pressed={selectedTitle === t.title}
                onclick={() =>
                  (selectedTitle = selectedTitle === t.title ? null : t.title)}
                >{t.title}</button
              >
              {#if t.isCustom}
                <form
                  method="POST"
                  action="?/removeTitle"
                  use:enhance={submitAndRefresh(`'${t.title}' 옵션 제거`)}
                >
                  <input type="hidden" name="title" value={t.title} />
                  <button
                    type="submit"
                    class="chip-x"
                    title="옵션 제거 (과거 배정 기록은 유지)">×</button
                  >
                </form>
              {/if}
            </span>
          {/each}
          {#if addingTitle}
            <form
              method="POST"
              action="?/addTitle"
              class="term-free"
              use:enhance={submitAndRefresh("직위 옵션을 추가했습니다")}
            >
              <input
                class="p-input p-input--sm"
                type="text"
                name="title"
                required
                maxlength="20"
                placeholder="새 직위 이름"
              />
              <button type="submit" class="p-btn p-btn--sm">추가</button>
              <button
                type="button"
                class="p-btn p-btn--sm p-btn--quiet"
                onclick={() => (addingTitle = false)}>닫기</button
              >
            </form>
          {:else}
            <button
              type="button"
              class="chip add"
              onclick={() => (addingTitle = true)}>+ 직위 추가</button
            >
          {/if}
        </div>
      </div>
    </section>

    <section class="board" aria-labelledby="exec-board-heading">
      <div class="p-section-head">
        <SectionHeading number="§1" id="exec-board-heading"
          >{term} 배정 현황</SectionHeading
        >
        <p class="p-count">{assignments.length}명</p>
      </div>
      {#if assignments.length === 0}
        <p class="p-empty">이 학기에 배정된 임원이 없습니다.</p>
      {:else}
        <div class="groups">
          {#each [...grouped.entries()] as [title, list] (title)}
            <div class="group">
              <h3>{title}</h3>
              <ul>
                {#each list as a (a.memberId + a.title)}
                  <li>
                    <span class="person"
                      >{a.memberName} <small>{a.department}</small></span
                    >
                    <form
                      method="POST"
                      action="?/unassign"
                      use:enhance={submitAndRefresh(
                        `${a.memberName} — ${title} 해제`,
                      )}
                    >
                      <input type="hidden" name="memberId" value={a.memberId} />
                      <input type="hidden" name="term" value={term} />
                      <input type="hidden" name="title" value={title} />
                      <button
                        type="submit"
                        class="p-btn p-btn--sm p-btn--danger">해제</button
                      >
                    </form>
                  </li>
                {/each}
              </ul>
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <section class="board" aria-labelledby="exec-assign-heading">
      <div class="p-section-head">
        <SectionHeading number="§2" id="exec-assign-heading"
          >배정하기 {selectedTitle
            ? `— ${term} / ${selectedTitle}`
            : ""}</SectionHeading
        >
      </div>
      {#if !selectedTitle}
        <p class="p-empty">위에서 직위를 먼저 선택하세요.</p>
      {:else if candidates.length === 0}
        <p class="p-empty">
          배정 가능한 회원이 없습니다 (운영 회원 DB 기준 — 재가입 승인된 회원만
          후보).
        </p>
      {:else}
        <ul class="candidates">
          {#each candidates as c (c.id)}
            <li>
              <span class="person"
                >{c.name} <small>{c.department}</small>{#if !c.registered}<small
                    class="unreg">{term} 미등록</small
                  >{/if}</span
              >
              <form
                method="POST"
                action="?/assign"
                use:enhance={submitAndRefresh(
                  `${c.name} — ${selectedTitle} 배정`,
                )}
              >
                <input type="hidden" name="memberId" value={c.id} />
                <input type="hidden" name="term" value={term} />
                <input type="hidden" name="title" value={selectedTitle} />
                <button type="submit" class="p-btn p-btn--sm">배정</button>
              </form>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</article>

<style>
  .results {
    display: grid;
    gap: 6px;
  }
  .picker {
    display: grid;
    gap: 12px;
    padding-block: 14px;
    border-top: 2px solid var(--rule-strong);
    border-bottom: 1px solid var(--rule);
  }
  .picker-row {
    display: grid;
    grid-template-columns: 3.5rem minmax(0, 1fr);
    gap: 12px;
    align-items: start;
  }
  .picker-row > .p-label {
    margin: 0;
    padding-top: 10px;
  }
  .chips {
    align-items: center;
  }
  .title-chip-wrap {
    display: inline-flex;
    align-items: center;
  }
  .title-chip-wrap form {
    margin: 0;
  }
  .chip.add {
    border-style: dashed;
    color: var(--meta);
  }
  .chip-x {
    min-width: 32px;
    min-height: 40px;
    padding: 0 6px;
    border: 0;
    background: transparent;
    color: var(--meta);
    font-family: var(--font-sans);
    font-size: 1rem;
    cursor: pointer;
  }
  .chip-x:hover {
    color: var(--danger-ink);
  }
  .term-free {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin: 0;
  }
  .term-free input {
    width: 8rem;
  }
  .groups {
    display: grid;
    gap: 20px;
  }
  .group h3 {
    margin: 0 0 6px;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--accent);
  }
  .board ul {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--rule-strong);
    border-bottom: 1px solid var(--rule-strong);
  }
  .board li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px 12px;
    padding: 8px 0;
    border-bottom: 1px solid var(--rule-row);
  }
  .board li:last-child {
    border-bottom: 0;
  }
  .board li form {
    margin: 0;
  }
  .person {
    font-family: var(--font-serif);
    font-size: 0.9375rem;
    font-weight: 600;
  }
  small {
    margin-left: 6px;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--meta);
  }
  small.unreg {
    color: var(--accent);
  }
  .candidates {
    max-height: 24rem;
    overflow-y: auto;
  }
  @media (max-width: 520px) {
    .picker-row {
      grid-template-columns: 1fr;
      gap: 4px;
    }
    .picker-row > .p-label {
      padding-top: 0;
    }
  }
</style>
