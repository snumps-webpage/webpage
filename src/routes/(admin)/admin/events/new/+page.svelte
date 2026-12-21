<script lang="ts">
  import { enhance } from "$app/forms";
  import PageHead from "$lib/components/paper/PageHead.svelte";
  let { data, form } = $props();
</script>

<article class="new-event">
  <PageHead title="새 이벤트 만들기" meta="관리 · 이벤트 초안">
    {#snippet lead()}
      <p>초안으로 만든 이벤트는 운영 대시보드에서 열고 닫습니다.</p>
    {/snippet}
  </PageHead>

  <form method="POST" use:enhance class="p-body event-form">
    <div class="p-control">
      <label for="title" class="p-label">이벤트 제목</label>
      <input
        class="p-input"
        type="text"
        id="title"
        name="title"
        required
        aria-invalid={Boolean(form?.issues?.title)}
        aria-describedby={form?.issues?.title ? "title-error" : undefined}
        placeholder="예: 2026-2 개강총회"
      />
      {#if form?.issues?.title}<small
          id="title-error"
          class="p-error field-error">{form.issues.title}</small
        >{/if}
    </div>

    <div class="p-control">
      <label for="date" class="p-label">일시</label>
      <input
        class="p-input"
        type="datetime-local"
        id="date"
        name="date"
        required
        aria-invalid={Boolean(form?.issues?.startsAtLocal)}
        aria-describedby={form?.issues?.startsAtLocal
          ? "date-error"
          : undefined}
      />
      {#if form?.issues?.startsAtLocal}<small
          id="date-error"
          class="p-error field-error">{form.issues.startsAtLocal}</small
        >{/if}
    </div>

    <div class="p-control">
      <label for="type" class="p-label">활동 종류</label>
      <select
        id="type"
        name="type"
        required
        class="p-select"
        aria-invalid={Boolean(form?.issues?.type)}
        aria-describedby={form?.issues?.type ? "type-error" : undefined}
      >
        {#each data.activityTypes as type (type)}
          <option value={type}>{type}</option>
        {/each}
      </select>
      {#if form?.issues?.type}<small id="type-error" class="p-error field-error"
          >{form.issues.type}</small
        >{/if}
    </div>

    <div class="p-actions actions">
      <a href="/admin" class="p-btn">취소</a>
      <button class="p-btn p-btn--primary">초안 만들기</button>
    </div>
  </form>
</article>

<style>
  .event-form {
    display: grid;
    gap: 20px;
    max-width: 36rem;
  }
  .p-error {
    display: block;
  }
  .actions {
    padding-top: 16px;
    border-top: 1px solid var(--rule);
  }
</style>
