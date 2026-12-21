<script lang="ts">
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import SeminarRequestForm from "$lib/components/seminar/SeminarRequestForm.svelte";

  let { data, form } = $props();
</script>

<MemberPage
  title="세미나 개설 신청"
  meta="세미나 · 신청 후 승인 · 일정은 승인 뒤 조율"
>
  {#snippet lead()}
    <p>
      한 신청서는 한 번의 발표를 제안합니다. 주제와 발표자를 먼저 검토한 뒤,
      승인된 세미나의 일정은 운영진과 별도로 조율합니다.
    </p>
  {/snippet}

  <SeminarRequestForm
    mode="create"
    initialPresenters={data.initialPresenters}
    timingOptions={data.timingOptions}
    {form}
  />
</MemberPage>
