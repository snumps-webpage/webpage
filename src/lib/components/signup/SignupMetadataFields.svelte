<script lang="ts">
  import Field from "$lib/components/paper/Field.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  let { name = "", department = "", email = "" } = $props();
</script>

<section class="p-form-section" aria-labelledby="signup-metadata">
  <SectionHeading number="§1" id="signup-metadata" size="md"
    >계정 정보</SectionHeading
  >
  <p class="p-hint note">SNU 계정에서 가져온 값이라 여기서 바꿀 수 없습니다.</p>
  <div class="p-form-grid">
    <Field label="이름" id="name">
      {#snippet control(a)}
        <input class="p-input" type="text" id={a.id} value={name} disabled />
      {/snippet}
    </Field>
    <Field label="학과" id="department">
      {#snippet control(a)}
        <input
          class="p-input"
          type="text"
          id={a.id}
          value={department}
          disabled
        />
      {/snippet}
    </Field>
    <Field label="이메일" id="email">
      {#snippet control(a)}
        <input class="p-input" type="text" id={a.id} value={email} disabled />
      {/snippet}
    </Field>
  </div>
</section>

<style>
  .note {
    margin: -8px 0 0;
  }
</style>
