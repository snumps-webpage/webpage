import type {
  PublicActivityRecord,
  PublicFileReference,
  PublicGalleryRecord,
  PublicProjectRecord,
  PublicRecentSeminar,
  PublicSeminarRecord,
  PublicStudyRecord,
} from "$lib/domain/public-content";
import { thumbUrl } from "$lib/image";
import { assetUrl } from "$lib/server/public/archive";
import { getTable } from "$lib/server/data/tables";
import {
  hiddenActivityIds,
  hiddenActivityIdsOf,
} from "$lib/server/services/visibility";
import {
  getDirectoryIndex,
  getMemberDirectory,
} from "$lib/server/data/directory";
import {
  compareSemesters,
  termStartDateOrNull,
} from "$lib/server/core/semester";
import type { Seminar, Study } from "$lib/server/data/schemas";
import { speakerDisplay, speakerLine } from "$lib/domain/speakers";
import { compareSeminarsNewestFirst } from "$lib/domain/public-content";

/**
 * 공개 아카이브 목록(PUB-09~13). 페이지마다 자기 목록만 읽고 싣는다 —
 * 레이아웃 하나가 다섯 목록을 모든 하위 페이지에 싣던 구조는 기록이 쌓일수록
 * 모든 아카이브 응답이 함께 커졌다.
 *
 * 게스트에게 나가는 값이다: 제목·학기·이름·공개 파일만. 출석·신청자 명단,
 * 회원 id, 운영 상태, 연락처는 싣지 않는다. 각 페이지 테스트가 그 계약이다.
 */

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif"]);

function fileReference(s3Key: string): PublicFileReference {
  const name = decodeURIComponent(s3Key.split("/").pop() ?? s3Key);
  const extension = name.includes(".")
    ? (name.split(".").pop() ?? "").toLowerCase()
    : "";
  const kind =
    extension === "pdf"
      ? ("pdf" as const)
      : IMAGE_EXTENSIONS.has(extension)
        ? ("image" as const)
        : ("link" as const);
  return { id: s3Key, name, url: assetUrl(s3Key), kind };
}

/** "YYYY-MM-DD" from a stored KST-offset instant. */
function dateOnly(iso: string | null | undefined): string | null {
  return iso ? iso.slice(0, 10) : null;
}

const published = (seminars: readonly Seminar[]) =>
  seminars.filter((s) => s.publicationStatus === "published");

// 취소된 스터디는 열리지 않았다 — 공개 목록에는 상태가 없어 열린 것처럼 읽힌다.
const heldStudies = (studies: readonly Study[]) =>
  studies.filter((s) => s.status !== "cancelled");

/**
 * 읽기 실패는 목록 없이 `dataAvailable: false`로 돌려준다 — 페이지가 "기록을
 * 불러오지 못했다"를 보여 주고, 같은 레이아웃 아래 다른 페이지는 영향받지 않는다.
 */
export async function archiveList<T>(
  name: string,
  build: () => Promise<T[]>,
): Promise<{ items: T[]; dataAvailable: boolean }> {
  try {
    return { items: await build(), dataAvailable: true };
  } catch (e) {
    console.error(`[archive] ${name} unavailable:`, e);
    return { items: [], dataAvailable: false };
  }
}

export async function publicSeminars(): Promise<PublicSeminarRecord[]> {
  const [seminars, activities, directory] = await Promise.all([
    getTable("seminars"),
    getTable("activities"),
    getDirectoryIndex(),
  ]);
  const activityStart = new Map(activities.map((a) => [a.id, a.date.start]));
  return published(seminars)
    .sort((a, b) => compareSemesters(b.semester, a.semester))
    .map((s) => ({
      id: s.id,
      title: s.title,
      term: s.semester,
      description: s.description || s.note,
      // the seminar's own record (#7, #12)
      prerequisites: s.prerequisites,
      durationMinutes: s.durationMinutes,
      speakerLine: speakerLine(
        speakerDisplay(s, (id) => directory.get(id)?.name),
      ),
      scheduledAt: seminarStart(s, activityStart),
      // 장소는 세미나의 확정 일정에만 있다(활동·이벤트에는 자리가 없다).
      location: s.schedule?.location ?? null,
      files: s.materials.map(fileReference),
    }));
}

/** 세미나가 확정한 일정이 먼저 — 활동 날짜는 그것이 없을 때만. */
function seminarStart(
  s: Seminar,
  activityStart: ReadonlyMap<string, string>,
): string | null {
  return (
    s.schedule?.startsAt ??
    ((s.activityId && activityStart.get(s.activityId)) || null)
  );
}

/**
 * 첫 화면(게스트)의 최근 세미나 `limit`개 — 아카이브 목록(`publicSeminars`)과
 * 같은 기준(공개된 것만, `published`)에 회원 면의 숨김 규칙(`hiddenActivityIds`:
 * 출석 이벤트가 모두 취소된 활동)을 더하고, 같은 순서(`compareSeminarsNewestFirst`)로
 * 앞에서 자른다. 가장 많이 열리는 페이지라 소개글·자료는 싣지 않고, 발표자
 * 이름은 자른 몇 개에만 푼다.
 */
export async function recentPublicSeminars(
  limit = 4,
): Promise<PublicRecentSeminar[]> {
  const [seminars, activities, hidden, directory] = await Promise.all([
    getTable("seminars"),
    getTable("activities"),
    hiddenActivityIds(),
    getDirectoryIndex(),
  ]);
  const activityStart = new Map(activities.map((a) => [a.id, a.date.start]));
  return published(seminars)
    .filter((s) => !(s.activityId && hidden.has(s.activityId)))
    .map((s) => ({
      s,
      term: s.semester,
      scheduledAt: seminarStart(s, activityStart),
    }))
    .sort(compareSeminarsNewestFirst)
    .slice(0, limit)
    .map(({ s, scheduledAt }) => ({
      id: s.id,
      title: s.title,
      term: s.semester,
      kind: s.kind,
      scheduledAt,
      speakerLine: speakerLine(
        speakerDisplay(s, (id) => directory.get(id)?.name),
      ),
    }));
}

export async function publicStudies(): Promise<PublicStudyRecord[]> {
  const [studies, directory] = await Promise.all([
    getTable("studies"),
    getDirectoryIndex(),
  ]);
  return heldStudies(studies)
    .sort((a, b) => compareSemesters(b.semester, a.semester))
    .map((s) => ({
      id: s.id,
      title: s.title,
      term: s.semester,
      description: s.description,
      material: s.textbook || null,
      organizerNames: s.organizerIds.map(
        (id) => directory.get(id)?.name ?? "Unknown",
      ),
      files: [],
    }));
}

export async function publicActivities(): Promise<PublicActivityRecord[]> {
  const [activities, seminars, events] = await Promise.all([
    getTable("activities"),
    getTable("seminars"),
    getTable("events"),
  ]);
  // the member side's rule, not a copy (services/visibility.ts)
  const hidden = hiddenActivityIdsOf(seminars, events);
  return activities
    .filter((a) => !hidden.has(a.id))
    .sort((a, b) => b.date.start.localeCompare(a.date.start))
    .map((a) => ({
      id: a.id,
      title: a.title,
      type: a.type,
      date: a.date.start,
    }));
}

export async function publicGallery(): Promise<PublicGalleryRecord[]> {
  const [seminars, studies, dinners, activities] = await Promise.all([
    getTable("seminars"),
    getTable("studies"),
    getTable("gallery-dinner"),
    getTable("activities"),
  ]);
  const activityStart = new Map(activities.map((a) => [a.id, a.date.start]));
  const photo = (key: string) => ({
    thumbnailUrl: thumbUrl(assetUrl(key), 640),
    displayUrl: assetUrl(key),
  });
  return [
    ...published(seminars).flatMap((s) =>
      s.photos.map((key, index) => ({
        id: `seminar-${s.id}-${index}`,
        title: s.title,
        category: "seminar" as const,
        date:
          dateOnly(s.activityId ? activityStart.get(s.activityId) : null) ??
          termStartDateOrNull(s.semester),
        ...photo(key),
        alt: `${s.title} 활동 사진`,
      })),
    ),
    ...heldStudies(studies).flatMap((s) =>
      s.photos.map((key, index) => ({
        id: `study-${s.id}-${index}`,
        title: s.title,
        category: "study" as const,
        date: termStartDateOrNull(s.semester),
        ...photo(key),
        alt: `${s.title} 활동 사진`,
      })),
    ),
    ...dinners.flatMap((g) =>
      g.photos.map((key, index) => ({
        id: `dinner-${g.id}-${index}`,
        title: g.year,
        category: "dinner" as const,
        date:
          dateOnly(g.activityId ? activityStart.get(g.activityId) : null) ??
          (/^\d{4}$/.test(g.year) ? `${g.year}-01-01` : null),
        ...photo(key),
        alt: `${g.year} 회식 사진`,
      })),
    ),
  ];
}

export async function publicProjects(): Promise<PublicProjectRecord[]> {
  const members = await getMemberDirectory();
  return members
    .filter((m) => m.status !== "withdrawn" && m.project !== null)
    .map((m, index) => ({
      // Opaque list key — member row ids stay out of public payloads (D2).
      memberId: `project-${index}`,
      memberName: m.name,
      department: m.department,
      title: m.project!.title,
      url: m.project!.url ?? null,
    }));
}
