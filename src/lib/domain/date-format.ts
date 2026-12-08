const KST = "Asia/Seoul";

const SHORT_DATE_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  year: "numeric",
  month: "short",
  day: "numeric",
});

const MEDIUM_DATE_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  dateStyle: "medium",
});

const MEDIUM_DATE_TIME_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  dateStyle: "medium",
  timeStyle: "short",
});

const LONG_DATE_TIME_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  dateStyle: "long",
  timeStyle: "short",
});

const WEEKDAY_MD_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  month: "long",
  day: "numeric",
  weekday: "short",
});

const WEEKDAY_MD_TIME_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const WEEKDAY_YMD_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
});

const WEEKDAY_YMD_TIME_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const TIME_HM_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  hour: "2-digit",
  minute: "2-digit",
});

const LOCAL_INPUT_FMT = new Intl.DateTimeFormat("sv-SE", {
  timeZone: KST,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const toDate = (value: string | Date): Date =>
  value instanceof Date ? value : new Date(value);

export const formatKstShortDate = (value: string | Date): string =>
  SHORT_DATE_FMT.format(toDate(value));

export const formatKstMediumDate = (value: string | Date): string =>
  MEDIUM_DATE_FMT.format(toDate(value));

export const formatKstMediumDateTime = (value: string | Date): string =>
  MEDIUM_DATE_TIME_FMT.format(toDate(value));

export const formatKstLongDateTime = (value: string | Date): string =>
  LONG_DATE_TIME_FMT.format(toDate(value));

export const formatKstTime = (value: string | Date): string =>
  TIME_HM_FMT.format(toDate(value));

export function formatKstSchedule(
  value: string | Date,
  options: { includeYear?: boolean; includeTime?: boolean } = {},
): string {
  const { includeYear = false, includeTime = true } = options;
  const fmt = includeYear
    ? includeTime
      ? WEEKDAY_YMD_TIME_FMT
      : WEEKDAY_YMD_FMT
    : includeTime
      ? WEEKDAY_MD_TIME_FMT
      : WEEKDAY_MD_FMT;
  return fmt.format(toDate(value));
}

export const formatKstLocalInput = (date: Date = new Date()): string =>
  LOCAL_INPUT_FMT.format(date).replace(" ", "T");
