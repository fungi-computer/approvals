import type { ApprovalRecord } from "./contract.js";
import { escapeApprovalQuote } from "./text.js";

/** Host-supplied human identity; the bounded reason remains quoted user text. */
export function denialFeedbackOpening(
  record: ApprovalRecord,
  person: string,
): string | null {
  return record.state === "denied" &&
    record.reason === "declined" &&
    record.by?.kind === "human" &&
    record.denialNote !== undefined
    ? `Denied by ${escapeApprovalQuote(JSON.stringify(person))}: ${escapeApprovalQuote(JSON.stringify(record.denialNote))}`
    : null;
}

/** Host lifecycle facts only: withdrawal never says a person declined or a deadline elapsed. */
export function approvalWithdrawalText(record: ApprovalRecord): string {
  if (record.state !== "withdrawn" || record.withdrawalCause === undefined)
    throw new Error("A withdrawal needs its recorded lifecycle cause");
  const opening =
    record.by === null
      ? "The request was withdrawn"
      : record.by.kind === "human"
        ? "The request was approved, but was withdrawn"
        : "The request was automatically approved, but was withdrawn";
  const cause =
    record.withdrawalCause === "restarted"
      ? " when the server restarted"
      : " when its waiting call ended";
  return `${opening}${cause}. Nothing ran.`;
}
