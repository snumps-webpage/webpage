<script lang="ts">
  import { page } from "$app/state";
  import DashboardActivityLedger from "$lib/components/dashboard/DashboardActivityLedger.svelte";
  import DashboardProfilePanel from "$lib/components/dashboard/DashboardProfilePanel.svelte";
  import DashboardStanding from "$lib/components/dashboard/DashboardStanding.svelte";
  import DashboardToday from "$lib/components/dashboard/DashboardToday.svelte";
  import DashboardWorkSummary from "$lib/components/dashboard/DashboardWorkSummary.svelte";
  import GuestLanding from "$lib/components/dashboard/GuestLanding.svelte";
  import MemberPage from "$lib/components/account/MemberPage.svelte";
  import Button from "$lib/components/paper/Button.svelte";
  import Golden from "$lib/components/paper/Golden.svelte";
  import Notice from "$lib/components/paper/Notice.svelte";

  let { data } = $props();
  const session = $derived(page.data.session);
</script>

<svelte:head>
  <title
    >{session?.user
      ? "활동 현황 · SNUMPS"
      : "서울대학교 수학문제연구회 SNUMPS"}</title
  >
</svelte:head>

{#if session?.user}
  {@const dashboard = data.streamed.dashboard}
  {#if dashboard && !("error" in dashboard)}
    {@const requestedSemester = page.url.searchParams.get("semester")}
    {@const selectedSemester =
      requestedSemester && dashboard.semesters.includes(requestedSemester)
        ? requestedSemester
        : data.currentSemesterKey}
    {@const activities = dashboard.activities.filter(
      (activity) => activity.semester === selectedSemester,
    )}
    {@const requests = dashboard.seminarRequests.map((request) => ({
      id: request.id,
      type: "seminar" as const,
      title: request.title,
      status: request.status,
      submittedAt: request.submittedAt,
      actionPath: null,
    }))}
    {@const studies = dashboard.myStudies.map((study) => ({
      id: study.id,
      title: study.title,
      semester: study.semester,
      status: study.status,
      relationship: study.role,
      canManage: study.role === "organizer",
    }))}
    {@const pendingTransfer = dashboard.pendingTransfers[0]
      ? {
          studyTitle: dashboard.pendingTransfers[0].title,
          fromMemberName: dashboard.pendingTransfers[0].fromMemberName,
        }
      : null}
    <MemberPage
      title="활동 현황"
      meta={`${selectedSemester} · ${dashboard.profile.name} · ${dashboard.profile.department}`}
    >
      {#snippet actions()}
        <Button href="/seminar/apply" variant="primary">세미나 신청</Button>
      {/snippet}
      <Golden asideLabel="내 정보">
        {#if dashboard.today.length > 0}
          <DashboardToday items={dashboard.today} />
        {/if}
        <DashboardWorkSummary {requests} {studies} {pendingTransfer}>
          {#key selectedSemester}
            <DashboardActivityLedger
              initialActivities={activities}
              semesters={dashboard.semesters}
              {selectedSemester}
            />
          {/key}
        </DashboardWorkSummary>

        {#snippet aside()}
          {#if dashboard.standing}
            <DashboardStanding standing={dashboard.standing} />
          {/if}
          <DashboardProfilePanel initialProfile={dashboard.profile} />
          <p class="p-meta generated-at">
            데이터 기준 {new Date(dashboard.generatedAt).toLocaleString(
              "ko-KR",
            )}
          </p>
        {/snippet}
      </Golden>
    </MemberPage>
  {:else if dashboard && "error" in dashboard}
    <MemberPage title="활동 현황" meta="일시적으로 불러올 수 없음">
      <Notice tone="error" role="alert">
        <p>{dashboard.error} 잠시 후 다시 시도해 주세요.</p>
      </Notice>
      <p class="retry"><Button href="/">새로고침</Button></p>
    </MemberPage>
  {:else}
    <GuestLanding recentSeminars={data.recentSeminars} />
  {/if}
{:else}
  <GuestLanding recentSeminars={data.recentSeminars} />
{/if}

<style>
  .generated-at {
    margin-top: 28px;
    font-size: var(--text-xs);
  }
  .retry {
    margin: 20px 0 0;
  }
</style>
