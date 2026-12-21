<script lang="ts">
  import { enhance } from "$app/forms";
  import { untrack } from "svelte";
  import type {
    DashboardOperationResult,
    DashboardProfile,
  } from "$lib/domain/dashboard";
  import Field from "$lib/components/paper/Field.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";

  let { initialProfile }: { initialProfile: DashboardProfile } = $props();
  let profile = $state({ ...untrack(() => initialProfile) });
  let open = $state(false);
  let processing = $state(false);
  let notice = $state<string | null>(null);
  let issues = $state<
    Partial<Record<"phone" | "background" | "_form", string>>
  >({});
</script>

<section class="profile-panel" aria-labelledby="profile-heading">
  <p class="p-kicker" id="profile-heading">내 정보</p>
  <dl class="p-dl identity">
    <dt>이름</dt>
    <dd>{profile.name}</dd>
    <dt>학과</dt>
    <dd>{profile.department}</dd>
    <dt>이메일</dt>
    <dd>{profile.email}</dd>
  </dl>

  <button
    class="p-btn p-btn--sm panel-toggle"
    type="button"
    aria-expanded={open}
    aria-controls="profile-form"
    onclick={() => (open = !open)}
  >
    내 정보 수정 <span aria-hidden="true">{open ? "−" : "+"}</span>
  </button>

  {#if open}
    <form
      id="profile-form"
      class="profile-form"
      method="POST"
      action="?/updateProfile"
      use:enhance={() => {
        processing = true;
        notice = null;
        issues = {};
        return async ({ result }) => {
          processing = false;
          if (result.type === "success") {
            const payload = result.data as DashboardOperationResult;
            if (payload.operation === "profileUpdated") {
              profile.phone = payload.profile.phone;
              profile.background = payload.profile.background;
              notice = "회원 정보를 저장했습니다.";
            }
            return;
          }
          if (result.type === "failure") {
            const payload = result.data as { issues?: typeof issues };
            issues = payload.issues ?? {
              _form: "회원 정보를 저장하지 못했습니다.",
            };
          } else {
            issues = { _form: "회원 정보를 저장하지 못했습니다." };
          }
        };
      }}
    >
      {#if notice}<Notice tone="success" role="status"><p>{notice}</p></Notice
        >{/if}
      {#if issues._form}<Notice tone="error" role="alert"
          ><p>{issues._form}</p></Notice
        >{/if}
      <Field label="전화번호" id="dashboard-phone" error={issues.phone}>
        {#snippet control(a)}
          <input
            class="p-input"
            id={a.id}
            name="phone"
            type="tel"
            value={profile.phone}
            aria-invalid={a.invalid}
            aria-describedby={a.describedBy}
          />
        {/snippet}
      </Field>
      <Field
        label="관심 분야와 배경지식"
        id="dashboard-background"
        error={issues.background}
      >
        {#snippet control(a)}
          <textarea
            class="p-textarea"
            id={a.id}
            name="background"
            rows="4"
            aria-invalid={a.invalid}
            aria-describedby={a.describedBy}>{profile.background}</textarea
          >
        {/snippet}
      </Field>
      <button class="p-btn p-btn--primary p-btn--block" disabled={processing}
        >{processing ? "저장 중…" : "정보 저장"}</button
      >
    </form>
  {/if}
</section>

<style>
  .identity {
    font-size: var(--text-sm);
  }
  .panel-toggle {
    margin-top: 16px;
  }
  .panel-toggle span {
    font-family: var(--font-mono);
  }
  .profile-form {
    display: grid;
    gap: 16px;
    margin-top: 16px;
  }
</style>
