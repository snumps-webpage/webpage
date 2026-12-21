// @vitest-environment node
import { describe, expect, it } from "vitest";
import { render } from "svelte/server";
import GuestLanding from "./GuestLanding.svelte";
import DashboardToday from "./DashboardToday.svelte";
import DashboardStanding from "./DashboardStanding.svelte";
import type { PublicRecentSeminar } from "$lib/domain/public-content";
import type { DashboardTodayItem } from "$lib/domain/dashboard";

/** 첫 화면의 새 세 부분: 최근 세미나(게스트), 오늘 체크인·회칙 지위(회원). */

const seminar = (
  id: string,
  over: Partial<PublicRecentSeminar> = {},
): PublicRecentSeminar => ({
  id,
  title: `세미나 ${id}`,
  term: "26-2",
  kind: "regular",
  scheduledAt: "2026-11-20T19:00:00+09:00",
  speakerLine: "김수학",
  ...over,
});

const guest = (recentSeminars: PublicRecentSeminar[]) =>
  render(GuestLanding, { props: { recentSeminars } }).body;

/** The <article> that holds this title. */
function article(body: string, title: string) {
  const at = body.indexOf(title);
  return body.slice(
    body.lastIndexOf("<article", at),
    body.indexOf("</article>", at),
  );
}

describe("guest home recent seminars", () => {
  it("renders the newest large in the main column and the rest in the margin", () => {
    const body = guest([
      seminar("a"),
      seminar("b", { kind: "irregular", speakerLine: "홍길동 (KAIST, 초청)" }),
      seminar("c", { kind: null, scheduledAt: null }),
      seminar("d"),
    ]);
    expect(body).toContain("최근 세미나");
    expect(body).toContain('href="/archive/seminars"');
    const main = body.slice(
      body.indexOf("p-golden__main", body.indexOf("최근 세미나")),
      body.indexOf("p-golden__aside", body.indexOf("최근 세미나")),
    );
    expect(main).toContain("세미나 a");
    expect(main).not.toContain("세미나 b");

    expect(article(body, "세미나 a")).toContain("정기 세미나 ·");
    expect(article(body, "세미나 a")).toContain('href="/archive/seminars/a"');
    expect(article(body, "세미나 b")).toContain(
      "비정기 · 2026년 11월 20일 · 홍길동 (KAIST, 초청)",
    );
    // no kind, no date: the term stands in, nothing invented
    expect(article(body, "세미나 c")).toContain("2026년 2학기 · 김수학");
    expect(article(body, "세미나 c")).not.toContain("정기");
  });

  it("numbers 활동 §2 after the seminars, §1 without them", () => {
    const one = guest([seminar("a")]);
    expect(one).toMatch(/§2<\/span>(<!--[^>]*-->)*활동/);
    // one seminar: no empty margin column
    expect(
      one.slice(one.indexOf("최근 세미나"), one.indexOf('id="activities"')),
    ).not.toContain("p-golden__aside");
    const none = guest([]);
    expect(none).not.toContain("최근 세미나");
    expect(none).toMatch(/§1<\/span>(<!--[^>]*-->)*활동/);
  });
});

const todayItem = (
  over: Partial<DashboardTodayItem> = {},
): DashboardTodayItem => ({
  eventId: "e1",
  title: "Topological String Field Theory",
  type: "세미나",
  startsAt: "2026-12-21T19:00:00+09:00",
  kind: "regular",
  location: "27동 220호",
  sessionNo: null,
  speakerLine: "김수학",
  checkInPath: "/events/p1/c1",
  ...over,
});

describe("dashboard 오늘", () => {
  it("links each event's check-in button to the existing check-in page", () => {
    const body = render(DashboardToday, {
      props: {
        items: [
          todayItem(),
          todayItem({
            eventId: "e2",
            title: "해석학 스터디",
            type: "스터디",
            kind: null,
            location: null,
            sessionNo: 3,
            checkInPath: "/events/p2/c2",
          }),
        ],
      },
    }).body;
    expect(body).toContain('aria-label="오늘"');
    expect(article(body, "Topological")).toContain('href="/events/p1/c1"');
    expect(article(body, "Topological")).toContain(
      "오늘 · 오후 07:00 · 27동 220호",
    );
    expect(article(body, "Topological")).toContain("정기 세미나 · 김수학");
    expect(article(body, "해석학 스터디")).toContain('href="/events/p2/c2"');
    expect(article(body, "해석학 스터디")).toContain("스터디 3회차");
    expect(body.match(/출석 체크인/g)).toHaveLength(2);
  });
});

describe("dashboard standing", () => {
  it("shows an associate's progress toward 정회원", () => {
    const body = render(DashboardStanding, {
      props: {
        standing: { standing: "associate", records: 2, threshold: 3 },
      },
    }).body;
    expect(body).toContain("정회원까지");
    expect(body).toMatch(/2\s*<span class="of[^"]*">\/ 3 활동/);
    expect(body).toContain('aria-label="활동 3회 중 2회"');
    expect(body.match(/class="step[^"]*filled/g)).toHaveLength(2);
    expect(body).toContain(
      "요건을 채운 다음 날 자동으로 정회원이 됩니다. (회칙 제5조 ④)",
    );
  });

  it.each([
    ["regular", 5, "정회원 · 활동 5회"],
    ["alumni", 4, "동문 · 활동 4회"],
  ] as const)(
    "shows %s their standing, no progress",
    (standing, records, text) => {
      const body = render(DashboardStanding, {
        props: { standing: { standing, records, threshold: 3 } },
      }).body;
      expect(body).toContain(text);
      expect(body).not.toContain("정회원까지");
    },
  );
});
