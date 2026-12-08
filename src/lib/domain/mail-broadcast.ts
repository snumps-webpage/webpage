/**
 * 공지 일괄 발송(broadcast) 화면과 서버가 공유하는 브라우저 안전 도메인 타입.
 * 프론트엔드 컴포넌트가 `$lib/server/*`를 직접 import하지 않도록 분리한다.
 */

export type BroadcastProblem =
  "bad-key" | "missing" | "too-large" | "unreadable" | "no-subject" | "no-body";

export type DraftProblem =
  "no-subject" | "no-body" | "too-large-draft" | "bad-input";

export interface MailBroadcastRecord {
  id: string;
  messageId: string;
  subject: string;
  sentBy: string;
  startedAt: string;
  finishedAt: string | null;
  recipientCount: number;
  batchesSent: number;
  batchesFailed: number;
  status: "sending" | "sent" | "partial" | "failed";
}

export interface BroadcastPreview {
  messageId: string;
  /** 초안이 있으면 초안 제목 */
  subject: string;
  /** 편집 불가일 때만: 꼬리말 포함 미리보기 본문. 편집 가능하면 null (D-000208) */
  html: string | null;
  /** 꼬리말 없는 편집용 HTML(미리보기와 같은 서명 주소). 편집 불가면 null */
  editableHtml: string | null;
  /** 편집 가능할 때만: 꼬리말 HTML 조각. 미리보기 = `editableHtml + footerHtml` (D-000208) */
  footerHtml: string | null;
  editable: boolean;
  /** 편집 불가 이유: HTML 본문 없음 / 미리보기 예산 초과 (D-000209) */
  notEditableReason: "no-html" | "too-large" | null;
  draft: {
    subject: string;
    removedAttachments: number[];
    savedAt: string;
    savedBy: string;
  } | null;
  /** 응답이 전송 크기 상한(PREVIEW_RESPONSE_BUDGET)을 넘어 HTML을 뺐으면 true(텍스트본만 보여 줌, D-000212) */
  htmlOmitted: boolean;
  /** 텍스트본이 혼자 예산을 넘어 앞부분만 남겼으면 true */
  textTruncated: boolean;
  text: string;
  /**
   * 원본 첨부 전부(색인 = `removedAttachments` 기준). 뺀 것은 draft로 판단.
   * `inBody`: 원본 본문 사진 — 빼기 체크 대신 본문에서 지움 (D-000200)
   */
  attachments: {
    filename: string | null;
    size: number;
    inline: boolean;
    inBody: boolean;
  }[];
  recipientCount: number;
  existing: MailBroadcastRecord | null;
}
