import { z } from "zod";
import { SPEAKER_LIMITS } from "$lib/domain/speakers";
import { DateTime, Id } from "./common";

const Email = z.string().email().max(SPEAKER_LIMITS.email).or(z.literal(""));

/** 이주 전 자유 텍스트 칸(externalPresenters)의 상한 — 그 원문이 이름 칸에 온다. */
const LEGACY_NAME_MAX = 500;

/**
 * 세미나·신청이 가진 외부 연사 사본. 입력 규칙의 원천은
 * domain/speakers.ts다. 이름만 저장 상한이 더 넓다: 이주한 자유 텍스트
 * ("김철수, 이영희" 같은)를 자르지 않고 담기 위해서다.
 * `speakerId`가 null이면 명단 밖이다(이주분, 아직 승인되지 않은 신청).
 */
export const StoredExternalSpeakerSchema = z.object({
  speakerId: Id.nullable(),
  name: z.string().min(1).max(LEGACY_NAME_MAX),
  affiliation: z.string().max(SPEAKER_LIMITS.affiliation),
  bio: z.string().max(SPEAKER_LIMITS.bio),
  email: Email,
});

export const StoredPresenterEmailsSchema = z.record(Id, Email);

/**
 * 외부 연사 명단 — 승인된 신청의 외부 연사가 오르고 관리자가 고친다.
 * 회원 표와 분리해 운영 로직(로그인·권한·활동 인정)이 읽지 않게 한다.
 * 연락처가 있으므로 공개 load에 싣지 않는다(검색 결과는 이름·소속만).
 */
export const SpeakerSchema = z.object({
  id: Id,
  name: z.string().min(1).max(SPEAKER_LIMITS.name),
  affiliation: z.string().max(SPEAKER_LIMITS.affiliation),
  bio: z.string().max(SPEAKER_LIMITS.bio),
  email: Email,
  createdAt: DateTime,
  updatedAt: DateTime,
});
export type Speaker = z.infer<typeof SpeakerSchema>;
