<script lang="ts">
  import Field from "$lib/components/paper/Field.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  let {
    title = "Submission",
    phone = "",
    studentId = "",
    background = "",
    issues = {},
  } = $props();
</script>

<section class="p-form-section" aria-labelledby="signup-contact">
  <SectionHeading number="§2" id="signup-contact" size="md"
    >{title}</SectionHeading
  >
  <div class="p-form-grid">
    <Field label="학번" id="studentId" required error={issues.studentId}>
      {#snippet control(a)}
        <input
          class="p-input"
          type="text"
          id={a.id}
          name="studentId"
          value={studentId}
          required
          placeholder="2024-12345"
          pattern="[0-9][0-9][0-9][0-9]-?[0-9]+"
          title="학번을 2024-12345 형식으로 입력해주세요."
          inputmode="numeric"
          aria-invalid={a.invalid}
          aria-describedby={a.describedBy}
        />
      {/snippet}
    </Field>
    <Field label="전화번호" id="phone" required error={issues.phone}>
      {#snippet control(a)}
        <input
          class="p-input"
          type="tel"
          id={a.id}
          name="phone"
          value={phone}
          required
          placeholder="010-0000-0000"
          pattern="[0-9][0-9][0-9]-?[0-9][0-9][0-9][0-9]-?[0-9][0-9][0-9][0-9]"
          title="11자리 숫자 또는 XXX-XXXX-XXXX 형식으로 입력해주세요."
          inputmode="tel"
          autocomplete="tel"
          aria-invalid={a.invalid}
          aria-describedby={a.describedBy}
        />
      {/snippet}
    </Field>
  </div>
  <Field label="배경지식" id="background" error={issues.background}>
    {#snippet control(a)}
      <textarea
        class="p-textarea"
        id={a.id}
        name="background"
        rows="4"
        placeholder="관심 분야나 관련 경험을 적어주세요."
        aria-invalid={a.invalid}
        aria-describedby={a.describedBy}>{background}</textarea
      >
    {/snippet}
  </Field>
</section>
