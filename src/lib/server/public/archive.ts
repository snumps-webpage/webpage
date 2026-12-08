import { env } from "$env/dynamic/private";
import {
  getDirectoryIndex,
  getMemberDirectory,
} from "$lib/server/data/directory";
import { getTable } from "$lib/server/data/tables";
import { currentTerm } from "$lib/server/core/semester";
import { formatPhoneForDisplay } from "$lib/utils";
import { PUBLIC_EXECUTIVE_TITLES } from "$lib/domain/executive-profile";
import {
  createPublicExecutiveResolver,
  type PublicExecutiveResolver,
} from "$lib/server/services/executive-profiles";
import { memberActivityIndex } from "$lib/server/public/member-activity";
import { speakerDisplay } from "$lib/domain/speakers";

/**
 * Public-zone reads (API-SPEC §3 / BE-60·61). EVERYTHING here is guest-facing:
 * only the D2 public fields ever leave these functions — no private-info
 * fields (one exception: the current president's and vice-president's
 * phone, opt-out by hidePublicPhone — getPublicExecutives), no isAdmin, no
 * operational lists, no withdrawn members on the roster. The BE-64 snapshot
 * suite enforces that contract.
 */

let warnedMissingCdn = false;

/**
 * 자산의 URL.
 *
 * 기본값은 **앱 경로**(`/media/<key>`)다. `assets` 버킷은 비공개이고, 누가 그
 * 파일을 받을 수 있는지는 요청마다 라우트가 판정한다(services/asset-access.ts).
 * 예전처럼 공개 CDN URL을 그대로 실어 보내면 "URL을 아는 것"이 곧 권한이 되어,
 * 취소된 세미나의 자료가 이미 나간 링크로 계속 내려간다(C-22).
 *
 * `ASSETS_ACCESS=public`은 탈출구다 — 버킷을 아직 비공개로 바꾸지 않은 환경에서
 * 배포 순서 때문에 화면이 깨지지 않도록, 예전 동작(CDN 직접 링크)을 유지한다.
 * 그 모드에서 CDN이 설정돼 있지 않으면 빈 문자열을 돌려준다: URL 자리에 진단
 * 문자열을 넣으면 `{#if url}` 가드가 통과해 브라우저가 깨진 이미지를 그린다(W-8).
 */
export function assetUrl(s3Key: string): string {
  if (!s3Key) return "";
  if (env.ASSETS_ACCESS !== "public") return `/media/${s3Key}`;

  const cdn = env.ASSETS_CDN_URL;
  if (!cdn) {
    if (!warnedMissingCdn) {
      warnedMissingCdn = true;
      console.warn(
        "[assets] ASSETS_ACCESS=public but ASSETS_CDN_URL is not set — asset URLs resolve to empty",
      );
    }
    return "";
  }
  return `${cdn.replace(/\/$/, "")}/${s3Key}`;
}

/**
 * PUB-15: the public roster — D2 fields, withdrawn members excluded.
 *
 * Each row also carries its id (the `/members/[id]` path), the charter
 * standing and how many public seminars and studies the person hosted
 * (snumps-webpage/D-000051·063·068·070·077). The stored status never leaves:
 * the standing is computed from this term's registration and the records.
 * The attendance list stays on the member's own page: the roster would
 * otherwise ship every attendance of every member.
 */
export async function getPublicMembers() {
  const [members, index] = await Promise.all([
    getMemberDirectory(),
    memberActivityIndex({ publicOnly: true }),
  ]);
  return members
    .flatMap((m) => {
      // withdrawn members have no place on the roster
      if (m.status === "withdrawn") return [];
      const { activity, standing } = index.of(m);
      return [
        {
          id: m.id,
          name: m.name,
          department: m.department,
          joinedAt: m.joinedAt,
          roles: m.roles,
          standing,
          hostedSeminars: activity.hostedSeminars.length,
          hostedStudies: activity.hostedStudies.length,
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

/**
 * PUB-01/05: executives derived from roles. 공개 회장단은 회장·부회장 두 직책만,
 * 회장 먼저 노출한다 (부장 등은 관리자 화면에만). 한 학기 같은 직책 복수면 전원.
 *
 * 연락처: **현재 학기 회장·부회장의 개인정보 전화번호를 자동 공개**한다 (운영자
 * 결정, 2026-09-01). private-info는 원칙상 공개 로드에 나가지 않지만(§3), 현
 * 회장단의 전화번호는 이 예외로 노출한다 — 대상은 현재 학기 회장/부회장, 필드는
 * 전화번호로 한정. 과거 학기·다른 직책·다른 필드는 절대 노출하지 않는다.
 */
const PUBLIC_EXECUTIVE_ORDER = PUBLIC_EXECUTIVE_TITLES;

export async function getPublicExecutives() {
  const { terms } = await executiveHolders({
    latestOnly: false,
    withProfiles: false,
  });
  return terms.map(({ term, holders }) => ({
    term,
    holders: holders.map(({ holder }) => holder),
  }));
}

/**
 * 루트 레이아웃 푸터 전용 — 최신 학기 회장·부회장만 반환한다.
 * 과거 전 학기를 매 페이지 HTML에 직렬화하지 않고, 탈퇴한 현 회장단이 없으면
 * `executive-profiles` 표도 읽지 않는다.
 */
export async function getCurrentPublicExecutives() {
  const { terms } = await executiveHolders({
    latestOnly: true,
    withProfiles: false,
  });
  return terms.map(({ term, holders }) => ({
    term,
    holders: holders.map(({ holder }) => holder),
  }));
}

/**
 * 역대 회장단 페이지 전용 — holder마다 본인이 고른 공개 프로필을 붙인다
 * (services/executive-profiles). 루트 레이아웃은 모든 페이지에서
 * getCurrentPublicExecutives()를 부르므로, 프로필은 여기서만 싣는다.
 */
export async function getPublicExecutiveHistory() {
  const { terms, resolve } = await executiveHolders({
    latestOnly: false,
    withProfiles: true,
  });
  return terms.map(({ term, holders }) => ({
    term,
    holders: holders.map(({ holder, member }) => ({
      ...holder,
      profile: resolve.profile(member),
    })),
  }));
}

/**
 * 학기별 회장·부회장 — 공개 필드(holder)와, 해석용 명부 행(member)을 함께.
 * 탈퇴한 회장단도 자리는 남는다; 이름은 탈퇴하면서 남기기로 한 경우에만
 * 적힌다(createPublicExecutiveResolver).
 */
async function executiveHolders(options: {
  latestOnly: boolean;
  withProfiles: boolean;
}): Promise<{
  terms: {
    term: string;
    holders: {
      holder: {
        term: string;
        title: string;
        name: string;
        contact: string | null;
      };
      member: Awaited<ReturnType<typeof getMemberDirectory>>[number];
    }[];
  }[];
  resolve: PublicExecutiveResolver;
}> {
  const term = currentTerm();
  const [members, infos, legacyInfos, preloadedProfiles] = await Promise.all([
    getMemberDirectory(),
    getTable("private-info"),
    getTable("legacy-private-info"),
    options.withProfiles
      ? getTable("executive-profiles")
      : Promise.resolve(null),
  ]);
  // 현 회장단 전화 조회 전용. 운영 행이 우선이고, 운영 행에 번호가 없을 때만
  // legacy(재가입 전 아카이브)로 내려간다. **공개 거부는 사람 단위다** — 운영
  // 행의 hidePublicPhone은 legacy 번호까지 막는다. 예전에는 거부가 새 id의
  // 항목만 지워 legacy id로 옛 번호가 그대로 나갔다(audit LB16-1).
  const infoByMember = new Map(infos.map((i) => [i.memberId, i]));
  const legacyByMember = new Map(legacyInfos.map((i) => [i.memberId, i]));

  const contactFor = (m: (typeof members)[number]): string | null => {
    // 탈퇴 신청 중인 회원의 번호는 자동 공개하지 않는다(audit LB16-2)
    if (m.status === "withdrawn") return null;
    const own = infoByMember.get(m.id) ?? legacyByMember.get(m.id);
    if (own?.hidePublicPhone) return null;
    const archived = m.legacyMemberId
      ? legacyByMember.get(m.legacyMemberId)
      : undefined;
    const phone =
      own?.phone ||
      (archived && !archived.hidePublicPhone ? archived.phone : "");
    return phone ? formatPhoneForDisplay(phone) : null;
  };

  const rawByTerm = new Map<
    string,
    { title: string; member: (typeof members)[number] }[]
  >();
  for (const m of members) {
    for (const r of m.roles) {
      if (!(PUBLIC_EXECUTIVE_ORDER as readonly string[]).includes(r.title))
        continue;
      const list = rawByTerm.get(r.term) ?? [];
      list.push({ title: r.title, member: m });
      rawByTerm.set(r.term, list);
    }
  }

  const sortedTerms = [...rawByTerm.entries()].sort(([a], [b]) =>
    b.localeCompare(a),
  );
  const selectedTerms = options.latestOnly
    ? sortedTerms.slice(0, 1)
    : sortedTerms;

  const needsWithdrawnNames = selectedTerms.some(([, entries]) =>
    entries.some((e) => e.member.status === "withdrawn"),
  );
  const profiles =
    preloadedProfiles ??
    (needsWithdrawnNames ? await getTable("executive-profiles") : []);
  const resolve = createPublicExecutiveResolver({
    infos,
    legacyInfos,
    profiles,
  });

  const rank = (title: string) =>
    PUBLIC_EXECUTIVE_ORDER.indexOf(title as "회장");
  const terms = selectedTerms.map(([t, entries]) => ({
    term: t,
    holders: entries
      .map(({ title, member }) => ({
        holder: {
          term: t,
          title,
          name: resolve.name(member),
          // 현재 학기 회장/부회장만 전화 자동 공개 — 그 외는 null
          contact: t === term ? contactFor(member) : null,
        },
        member,
      }))
      .sort((x, y) => rank(x.holder.title) - rank(y.holder.title)),
  }));
  return { terms, resolve };
}

/**
 * PUB-09 detail: one published seminar, files resolved to asset URLs.
 * The lists live in server/public/archive-lists.ts.
 */
export async function getPublicSeminar(id: string) {
  const [seminars, directory] = await Promise.all([
    getTable("seminars"),
    getDirectoryIndex(),
  ]);
  const s = seminars.find((row) => row.id === id);
  // 목록과 같은 규칙 — 공개되지 않은 세미나는 id를 알아도 없는 것이다.
  if (!s || s.publicationStatus !== "published") return null;
  // 신청은 소개글·소요 시간의 대체값, 활동은 일정의 대체값만 준다 — 연결된
  // 행이 있을 때만 그 표를 읽는다.
  const [request, activity] = await Promise.all([
    s.sourceRequestId
      ? getTable("seminar-requests").then((rows) =>
          rows.find((r) => r.id === s.sourceRequestId),
        )
      : undefined,
    s.activityId && !s.schedule
      ? getTable("activities").then((rows) =>
          rows.find((a) => a.id === s.activityId),
        )
      : undefined,
  ]);
  return {
    id: s.id,
    title: s.title,
    semester: s.semester,
    // 세미나 자신의 소개글이 먼저 — 신청 설명은 신청 흐름으로 만든 세미나에만
    // 있고, 비고는 설명이 아니라 덧붙이는 말이다.
    description: s.description || request?.description || s.note,
    // 선수지식·소요 시간은 세미나 자신의 기록이다 (#7, #12). 신청서는 분이
    // 적히지 않았을 때의 자유 서술 소요 시간만 보탠다.
    prerequisites: s.prerequisites,
    duration:
      s.durationMinutes !== null
        ? `${s.durationMinutes}분`
        : (request?.duration ?? ""),
    scheduledAt: s.schedule?.startsAt ?? activity?.date.start ?? null,
    // 시각을 모르면(이주분, 활동 날짜로 떨어진 경우) 화면은 날짜만 보여 준다.
    startTimeKnown: s.schedule ? s.schedule.startTime !== null : false,
    // 이름·소속·약력만 — 연락 이메일은 공개하지 않는다(D-000283)
    speakers: speakerDisplay(s, (pid) => directory.get(pid)?.name),
    materials: s.materials.map(assetUrl),
    photos: s.photos.map(assetUrl),
    posterUrl: s.posterKey ? assetUrl(s.posterKey) : null,
    // 외부 영상 링크 — 관리자가 적은 그대로(https만, schemas/seminar.ts)
    videos: s.videos.map((v) => ({ url: v.url, title: v.title })),
  };
}
