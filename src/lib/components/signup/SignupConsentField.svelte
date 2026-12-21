<script lang="ts">
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";

  let { error = "" } = $props();
</script>

<section class="p-form-section" aria-labelledby="signup-consent">
  <SectionHeading number="§3" id="signup-consent" size="md"
    >개인정보 동의</SectionHeading
  >
  <div>
    <label class="p-choice consent-line">
      <input
        type="checkbox"
        name="agreement"
        required
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "agreement-error" : "agreement-hint"}
      />
      <span>개인정보 수집 및 이용에 동의합니다. (필수)</span>
    </label>
    {#if error}<p id="agreement-error" class="p-error consent-error">
        {error}
      </p>{/if}
    <p class="p-hint" id="agreement-hint">
      입력하신 정보는 동아리 운영 목적으로만 사용됩니다. 가입 승인 관련 사항은
      메일로 안내됩니다.
    </p>
  </div>
</section>

<style>
  .consent-line:has(input[aria-invalid="true"]) {
    border-color: var(--danger-ink);
  }
</style>
