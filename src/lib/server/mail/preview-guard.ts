/**
 * Preview deploys send with the production Gmail account, against the dev
 * database and the Preview env's ADMINS_EMAILS — real people. On a Vercel
 * preview every message is rerouted to the one address in PREVIEW_MAIL_TO,
 * so mail can still be checked there; without that address nothing is sent.
 * Applies only when VERCEL_ENV is "preview"; production and local runs are
 * untouched.
 */
import { env } from "$env/dynamic/private";
import { isSingleAddress } from "./address";

export type PreviewMailRoute =
  { kind: "send" } | { kind: "reroute"; to: string } | { kind: "drop" };

export function previewMailRoute(): PreviewMailRoute {
  if (env.VERCEL_ENV !== "preview") return { kind: "send" };
  const to = (env.PREVIEW_MAIL_TO ?? "").trim();
  return isSingleAddress(to) ? { kind: "reroute", to } : { kind: "drop" };
}

const LISTED = 20;

/** What the message would have done, put in front of the body. */
export function previewNotice(recipients: readonly string[]): string {
  const shown = recipients.slice(0, LISTED).join(", ");
  const more =
    recipients.length > LISTED ? ` 외 ${recipients.length - LISTED}명` : "";
  return [
    "[프리뷰 배포에서 우회된 메일]",
    `원래 수신자 ${recipients.length}명: ${shown}${more}`,
    "----------------------------------------",
    "",
  ].join("\n");
}

const RECIPIENT_HEADER = /^(to|cc|bcc):/i;

/**
 * Rewrites a finished RFC 822 message for the preview: every To/Cc/Bcc header
 * (with its folded continuation lines) is removed and one To: the preview
 * address is put first. The body and every other header stay byte-for-byte.
 */
export function rerouteRaw(
  raw: Buffer,
  to: string,
): { raw: Buffer; recipients: number } {
  const text = raw.toString("latin1");
  let end = text.indexOf("\r\n\r\n");
  const eol = end >= 0 ? "\r\n" : "\n";
  if (end < 0) end = text.indexOf("\n\n");
  if (end < 0) throw new Error("preview reroute: message has no header end");

  const lines = text.slice(0, end).split(eol);
  const kept: string[] = [];
  let dropping = false;
  let recipients = 0;
  for (const line of lines) {
    const continuation = /^[ \t]/.test(line);
    if (!continuation) dropping = RECIPIENT_HEADER.test(line);
    if (dropping) {
      recipients += (line.match(/@/g) ?? []).length;
      continue;
    }
    kept.push(line);
  }
  const head = [
    `To: ${to}`,
    `X-SNUMPS-Preview-Original-Recipients: ${recipients}`,
    ...kept,
  ].join(eol);
  return {
    raw: Buffer.from(head + text.slice(end), "latin1"),
    recipients,
  };
}
