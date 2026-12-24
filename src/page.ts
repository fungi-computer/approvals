import * as Struct from "effect/Struct";
import type {
  ApprovalAnswerInput,
  ApprovalView,
  Approvals,
  FullAccessState,
} from "./contract.js";

/** The same card without the field that a page from before fingerprints refuses. */
function olderView(view: ApprovalView): ApprovalView {
  return Struct.omit(view, ["fingerprint"]);
}

/** Full access without what only a newer page knows about each App's own rule. */
function olderState(state: FullAccessState): FullAccessState {
  return {
    ...state,
    exceptions: state.exceptions.map(
      Struct.pick(["module", "access", "enabled", "scope"]),
    ),
  };
}

/**
 * Approve for a page that cannot send a fingerprint. Every change to a stored
 * request raises its revision, so on a home whose card shows the stored request
 * alone, the current revision names exactly what that page showed. The ledger
 * still checks the fingerprint, so a change while this runs is refused.
 */
async function approveShownRevision(
  home: Approvals,
  input: ApprovalAnswerInput,
  refusal: Awaited<ReturnType<Approvals["answer"]>>,
) {
  const view = await home.get({
    recordId: input.recordId,
    readsFingerprint: true,
  });
  return view?.record.revision === input.expectedRevision &&
    view.fingerprint != null
    ? home.answer({ ...input, fingerprint: view.fingerprint })
    : refusal;
}

/**
 * The same approvals in the shape the asking page reads. A page refuses a card
 * or a setting with a field it does not know, and a page can be older than its
 * host: Apps update minutes later, a Team's own copy of an App when its owner
 * says so. A newer page says what it reads in each request. Only for a home
 * whose card shows nothing beside the stored request: a terminal's does.
 */
export function approvalsForPage(home: Approvals): Approvals {
  return {
    list: async (input) => {
      const page = await home.list(input);
      return input.readsFingerprint
        ? page
        : { ...page, items: page.items.map(olderView) };
    },
    get: async (input) => {
      const view = await home.get(input);
      return view === null || input.readsFingerprint ? view : olderView(view);
    },
    answer: async (input) => {
      const result = await home.answer(input);
      if (input.fingerprint !== undefined) return result;
      const answered =
        result.kind === "refused" &&
        result.reason === "stale-revision" &&
        input.decision === "approve"
          ? await approveShownRevision(home, input, result)
          : result;
      return answered.kind === "refused"
        ? answered
        : { ...answered, view: olderView(answered.view) };
    },
    setAutoApprove: (input) => home.setAutoApprove(input),
    getFullAccess: async (input) => {
      const state = await home.getFullAccess(input);
      return input.readsRuleDetails ? state : olderState(state);
    },
    setFullAccess: async (input) => {
      const result = await home.setFullAccess(input);
      return result.kind === "refused" || input.readsRuleDetails
        ? result
        : { ...result, state: olderState(result.state) };
    },
  };
}
