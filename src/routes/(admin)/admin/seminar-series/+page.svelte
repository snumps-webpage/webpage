<script lang="ts">
  import PageHead from "$lib/components/paper/PageHead.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import DataTable from "$lib/components/paper/DataTable.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import type { TableColumn } from "$lib/components/paper/types";
  let { data, form } = $props();
  let query = $state("");
  const visible = $derived(
    data.series.filter((s) =>
      `${s.title} ${s.description}`
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
    ),
  );
  const columns: TableColumn[] = [
    { id: "title", label: "세미나", rowHeader: true },
    { id: "sessions", label: "회차", align: "end", mono: true },
    { id: "published", label: "공개", align: "end", mono: true },
    { id: "manage", label: "관리", align: "end", hideLabel: true },
  ];
</script>

<svelte:head><title>세미나 회차 관리 · SNUMPS 관리자</title></svelte:head>
<article>
  <PageHead title="세미나 회차 관리" meta="관리 · 묶음 · 회차 · 출석">
    {#snippet actions()}
      <a class="p-btn" href="/admin/seminars">신청 심사·일정·공개 관리</a>
    {/snippet}
  </PageHead>

  <div class="p-body p-sections">
    {#if form?.error || form?.operation === "created"}
      <div class="notices">
        {#if form?.error}<Notice tone="error" role="alert">
            저장하지 못했습니다. {form.error} 다시 확인해 주세요.
          </Notice>{/if}
        {#if form?.operation === "created"}<Notice tone="success" role="status">
            세미나를 만들었습니다. <a
              href={`/admin/seminar-series/${form.seriesId}`}>회차 추가하기</a
            >
          </Notice>{/if}
      </div>
    {/if}

    <section aria-labelledby="series-create-heading">
      <div class="p-section-head">
        <SectionHeading number="§1" id="series-create-heading"
          >새 세미나 묶음</SectionHeading
        >
      </div>
      <details class="p-details create">
        <summary>새 세미나 묶음 만들기</summary>
        <form method="POST" action="?/create">
          <label class="p-control"
            ><span class="p-label">공통 제목</span>
            <input class="p-input" name="title" required maxlength="300" />
          </label>
          <label class="p-control"
            ><span class="p-label">소개</span>
            <textarea
              class="p-textarea"
              name="description"
              rows="3"
              maxlength="20000"></textarea>
          </label>
          <p class="p-hint">
            일정·발표자·자료·출석은 회차별로 관리합니다. 묶음 생성만으로 활동
            실적이 생기지 않습니다.
          </p>
          <button class="p-btn p-btn--primary" type="submit"
            >세미나 만들기</button
          >
        </form>
      </details>
    </section>

    <section aria-labelledby="series-list-heading">
      <div class="p-section-head">
        <SectionHeading number="§2" id="series-list-heading"
          >세미나 묶음</SectionHeading
        >
        <span class="p-count">{visible.length} / {data.series.length}</span>
      </div>
      <div class="p-toolbar">
        <label class="p-control search"
          ><span class="p-label">세미나 검색</span>
          <input
            class="p-input"
            type="search"
            bind:value={query}
            placeholder="제목·소개"
          />
        </label>
      </div>
      <DataTable
        {columns}
        rows={visible}
        rowId={(parent) => parent.id}
        number={1}
        caption="세미나 묶음과 회차 수"
        empty="표시할 세미나가 없습니다."
      >
        {#snippet cell(parent, col)}
          {#if col.id === "title"}
            <a href={`/admin/seminar-series/${parent.id}`}>{parent.title}</a>
          {:else if col.id === "sessions"}
            {parent.sessions.length}회차
          {:else if col.id === "published"}
            {parent.sessions.filter((s) => s.publicationStatus === "published")
              .length}개
          {:else}
            <a
              class="p-btn p-btn--sm"
              href={`/admin/seminar-series/${parent.id}`}>회차·출석 관리</a
            >
          {/if}
        {/snippet}
      </DataTable>
    </section>
  </div>
</article>

<style>
  .notices {
    display: grid;
    gap: 8px;
  }
  .create form {
    display: grid;
    gap: 16px;
    max-width: 44rem;
    padding-bottom: 8px;
  }
  .create form button {
    justify-self: start;
  }
  .search {
    flex: 1 1 18rem;
    max-width: 28rem;
  }
</style>
