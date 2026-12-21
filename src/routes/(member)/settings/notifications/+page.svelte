<script lang="ts">
  import { enhance } from "$app/forms";
  import AccountSettingsNav from "$lib/components/account/AccountSettingsNav.svelte";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";
  import SectionHeading from "$lib/components/paper/SectionHeading.svelte";
  import Tag from "$lib/components/paper/Tag.svelte";
  import type { MailPreferenceFormFailure } from "$lib/domain/account";

  let { data, form } = $props();
  let saving = $state(false);
  // Both fields are hidden inputs, so a field issue shows in the one alert.
  const issues = $derived(
    (form as { issues?: MailPreferenceFormFailure["issues"] } | null)?.issues,
  );
</script>

<svelte:head>
  <title>공지 수신 설정 · SNUMPS</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<MemberPage title="회원 설정" meta="회원 설정 · 공지 수신">
  {#snippet nav()}<AccountSettingsNav current="notifications" />{/snippet}

  {#if form?.success}
    <Notice tone="success" role="status" class="result-note"
      ><p>공지 메일 설정을 저장했습니다.</p></Notice
    >
  {:else if form?.error}
    <Notice tone="error" role="alert" class="result-note">
      <p>
        {issues?.type ??
          issues?.enabled ??
          "설정을 저장하지 못했습니다. 다시 시도해 주세요."}
      </p>
    </Notice>
  {/if}

  <section class="preference" aria-labelledby="announcement-heading">
    <div class="preference-copy">
      <SectionHeading number="§1" id="announcement-heading"
        >전 회원 공지 메일</SectionHeading
      >
      <p>
        승인된 세미나, 확정 일정, 공개 후 일정 변경·취소와 주요 동아리 공지를
        받습니다. 최신 일정은 웹페이지에서도 확인할 수 있습니다.
      </p>
    </div>
    <div class="preference-control">
      <Tag tone={data.mailPrefs.announcements ? "accent" : "muted"}>
        {data.mailPrefs.announcements ? "수신 중" : "수신 안 함"}
      </Tag>
      <form
        method="POST"
        action="?/setMailPref"
        use:enhance={() => {
          saving = true;
          return async ({ update }) => {
            await update();
            saving = false;
          };
        }}
      >
        <input type="hidden" name="type" value="announcements" />
        <input
          type="hidden"
          name="enabled"
          value={data.mailPrefs.announcements ? "false" : "true"}
        />
        <button class="p-btn" disabled={saving}>
          {saving
            ? "저장 중…"
            : data.mailPrefs.announcements
              ? "공지 메일 수신 중지"
              : "공지 메일 다시 받기"}
        </button>
      </form>
    </div>
  </section>

  {#if data.isCurrentExecutive}
    <section class="preference" aria-labelledby="phone-heading">
      <div class="preference-copy">
        <SectionHeading number="§2" id="phone-heading"
          >회장단 전화 공개</SectionHeading
        >
        <p>
          현 회장·부회장의 전화번호는 역대 회장단 페이지와 사이트 하단에 자동
          공개됩니다 (<span class="p-mono">{data.phone || "번호 없음"}</span>).
          공개를 원치 않으면 아래에서 끌 수 있습니다.
        </p>
      </div>
      <div class="preference-control">
        <Tag tone={data.hidePublicPhone ? "muted" : "accent"}>
          {data.hidePublicPhone ? "비공개" : "공개 중"}
        </Tag>
        <form
          method="POST"
          action="?/setPhonePublic"
          use:enhance={() => {
            saving = true;
            return async ({ update }) => {
              await update();
              saving = false;
            };
          }}
        >
          <input
            type="hidden"
            name="hide"
            value={data.hidePublicPhone ? "false" : "true"}
          />
          <button class="p-btn" disabled={saving}>
            {saving
              ? "저장 중…"
              : data.hidePublicPhone
                ? "전화번호 공개하기"
                : "전화번호 공개 중지"}
          </button>
        </form>
      </div>
    </section>
  {/if}

  <dl class="p-dl policy">
    <dt>수신 주소</dt>
    <dd class="p-mono">{data.email}</dd>
    <dt>적용 범위</dt>
    <dd>전 회원 공지</dd>
    <dt>발송 방식</dt>
    <dd>Bcc 전용</dd>
  </dl>
  <p class="p-hint footnote">
    * 가입·출석 처리처럼 계정 운영에 필요한 개별 알림은 이 설정과 별개입니다.
  </p>
</MemberPage>

<style>
  :global(.result-note) {
    margin-bottom: 24px !important;
  }
  .preference {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px 32px;
    padding: 24px 0;
    border-bottom: 1px solid var(--rule);
  }
  .preference:first-of-type {
    padding-top: 0;
  }
  .preference-copy {
    flex: 1 1 24rem;
    min-width: 0;
  }
  .preference-copy p {
    max-width: 40em;
    margin: 10px 0 0;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    line-height: 1.75;
    color: var(--ink-2);
  }
  .preference-control {
    display: grid;
    justify-items: end;
    gap: 10px;
  }
  .policy {
    margin-top: 28px;
  }
  .footnote {
    margin-top: 16px;
  }
  @media (max-width: 599px) {
    .preference-control {
      flex: 1 1 100%;
      justify-items: start;
    }
    .preference-control form,
    .preference-control .p-btn {
      width: 100%;
    }
  }
</style>
