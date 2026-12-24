import type {
  ApprovalAnswerInput,
  ApprovalAnswerer,
  ApprovalLedger,
} from "../src/index.js";

/** Answer as a person who read the current card: an approval carries its fingerprint. */
export async function answerShown(
  ledger: ApprovalLedger,
  input: Omit<ApprovalAnswerInput, "fingerprint">,
  actor: ApprovalAnswerer | null,
) {
  const shown =
    input.decision === "approve"
      ? await ledger.review(input.recordId, actor)
      : undefined;
  return ledger.answer(
    shown?.kind === "review"
      ? { ...input, fingerprint: shown.fingerprint }
      : input,
    actor,
  );
}
