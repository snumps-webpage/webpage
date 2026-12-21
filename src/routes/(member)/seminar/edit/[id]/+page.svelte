<script lang="ts">
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import SeminarRequestForm from "$lib/components/seminar/SeminarRequestForm.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  let { data, form } = $props();
</script>

<MemberPage title="세미나 신청 수정" meta="세미나 · 승인 대기 중인 신청만 수정">
  {#snippet lead()}
    <p>
      승인 대기 중인 신청서만 수정할 수 있습니다. 저장한 내용 전체가 다음 관리자
      검토에 사용됩니다.
    </p>
  {/snippet}

  <SeminarRequestForm
    mode="edit"
    timingOptions={data.timingOptions}
    initialValues={{
      title: data.request.title,
      description: data.request.description,
      prerequisites: data.request.prerequisites,
      duration: data.request.duration,
      attachmentUrl: data.request.attachment,
      preferredTiming: data.request.preferredTiming,
      kind: data.request.kind ?? "",
    }}
    initialPresenters={data.presenters}
    initialExternals={data.externals}
    {form}
  />

  {#if !form?.success}
    <section class="withdraw-section" aria-labelledby="withdraw-heading">
      <div>
        <SectionHeading id="withdraw-heading" size="md"
          >신청 철회</SectionHeading
        >
        <p class="p-hint">
          승인 대기 중인 신청만 철회할 수 있으며, 관리자 심사 목록에서 즉시
          제거됩니다.
        </p>
      </div>
      <form method="POST" action="?/withdraw">
        <button
          class="p-btn p-btn--danger"
          onclick={(event) => {
            if (!confirm("이 세미나 신청을 철회하시겠습니까?"))
              event.preventDefault();
          }}>신청 철회</button
        >
      </form>
    </section>
  {/if}
</MemberPage>

<style>
  .withdraw-section {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 24px;
    margin-top: 48px;
    padding: 20px 0 0;
    border-top: 1px solid var(--rule);
  }

  .withdraw-section > div {
    flex: 1 1 20rem;
  }

  @media (max-width: 599px) {
    .withdraw-section form,
    .withdraw-section button {
      width: 100%;
    }
  }
</style>
