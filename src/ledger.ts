import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import type { WatchdogSqliteOwner } from "@fungi.computer/watchdog";
import {
  approvalNeedsCredit,
  ApprovalRecordSchema,
  ApprovalEvidenceSchema,
  type ApprovalEvidence,
  ApprovalRefusalReasonSchema,
  ApprovalDenialNoteSchema,
  ApprovalRefusalCodeSchema,
  ApprovalRefusalDetailSchema,
  ApprovalGetInputSchema,
  ApprovalListInputSchema,
  ApprovalAnswerInputSchema,
  ApprovalAccessSchema,
  AutoApproveInputSchema,
  FullAccessGetInputSchema,
  FullAccessSetInputSchema,
  type ApprovalRecord,
  type Approvals,
  type ApprovalView,
  type ApprovalRefusal,
  ApprovalStandingSchema,
  type ApprovalAnswerInput,
  type ApprovalListInput,
  type AutoApproveInput,
  type FullAccessState,
  type PendingApproval,
} from "./contract.js";
import { priceLine, withPrice } from "./price.js";
import { ledgerSchema } from "./ledger-schema.js";

/** An approval stands through its claim and its run, whatever came of it. */
const standing = (
  record: Pick<ApprovalRecord, "state" | "reason">,
): NonNullable<ApprovalRefusal["stands"]> =>
  (record.state === "denied" && record.reason !== "unfinished") ||
  record.state === "withdrawn"
    ? record.state
    : "approved";

/** Canonical zero-effect or lifecycle refusal at a tool result boundary. */
export const ApprovalRefusalSchema = Schema.Struct({
  kind: Schema.Literal("refused"),
  reason: ApprovalRefusalReasonSchema,
  denialNote: Schema.optionalKey(ApprovalDenialNoteSchema),
  refusalDetail: Schema.optionalKey(ApprovalRefusalDetailSchema),
  refusalCode: Schema.optionalKey(ApprovalRefusalCodeSchema),
  stands: Schema.optionalKey(ApprovalStandingSchema),
});

/** Native owner of this ledger; the Local runtime supplies its own SQLite owner. */
export type ApprovalHome = Readonly<{
  kind: "team" | "oyster" | "local";
  id: string;
}>;

const defaultAutoApprove = {
  team: false,
  oyster: true,
  local: true,
} satisfies Readonly<Record<ApprovalHome["kind"], boolean>>;

/** What one Full access change did, for the host's audit log. */
export type FullAccessChange = Readonly<{
  memberId: string;
  agentId: string;
  enabled: boolean;
  dropped: FullAccessState["exceptions"];
}>;

/** The two Agent-wide rules that make Full access: every App, write and external. */
function fullAccessRules(
  agentId: string,
  enabled: boolean,
): readonly [AutoApproveInput, AutoApproveInput] {
  return [
    {
      scope: { agentId },
      family: { module: null, access: "write" },
      enabled,
    },
    {
      scope: { agentId },
      family: { module: null, access: "external" },
      enabled,
    },
  ];
}

/** A request is host-attested metadata and JSON bytes, never renderer-provided identity. */
export type ApprovalRequest = Readonly<{
  requester: ApprovalRecord["requester"];
  /** Host-attested origin, never an input key or a free-text display field. */
  source?: ApprovalRecord["description"]["source"];
  module: string;
  operation: string;
  /** Display copy from the admitted App catalog; never inferred from IDs. */
  subject?: ApprovalRecord["description"]["subject"];
  /** Host-built display entries; the input hash remains the authority. */
  fields?: readonly Readonly<{ label: string; value: string }>[];
  /** Host-authored consequence shown below the action. */
  summary?: string;
  /** Bound one pending operation family per Agent, across Sessions. */
  onePendingPerAgent?: boolean;
  access: ApprovalRecord["access"];
  reversibility: ApprovalRecord["reversibility"];
  authorityFence: string;
  /** Persisted turn/tool identity and operation ordinal; never random on retry. */
  idempotencyKey: string;
  inputJson: string;
  /** The waiting call's own deadline: the record never outlives the call that asked. */
  expiresAt?: number;
  /** The Agent command that asked, so cancelling it can withdraw its own cards only. */
  commandId?: string;
  /** Host-only containment escalation: a general auto-approve rule cannot bypass the sandbox. */
  requireHumanApproval?: boolean;
  /** Host-attested matching command-prefix policy; independent of the general auto-approve switch. */
  prefixPolicyApproved?: boolean;
  /**
   * What this call will cost the Team. The card shows it and an approval covers
   * that much; a higher price asks again.
   */
  priceMilliunits?: number;
}>;

/** Host-only policy read for an admitted Agent/module/access selection, not execution authority. */
export type AutoApproveQuery = Readonly<{
  agentId: ApprovalRequest["requester"]["agentId"];
  module: ApprovalRequest["module"];
  access: ApprovalRequest["access"];
}>;

/** Host-attested human identity and current authority over this exact operation. */
export type ApprovalAnswerer =
  | Readonly<{
      kind: "human";
      memberId: string;
      role: "owner" | "admin" | "member";
      actingForAgent: boolean;
      mayUseOperation: boolean;
    }>
  | Readonly<{ kind: "agent" | "key" }>;

/**
 * Host-attested authority to write one auto-approve rule. A Team home
 * resolves it against the exact rule: mayUseOperation for that family and
 * mayManageAgent (agent.manage on that Agent; owners and admins hold it
 * Team-wide). An answerer without mayManageAgent never manages an Agent.
 * Oyster and Local homes are owner-only.
 */
export type ApprovalRuleSetter =
  | ApprovalAnswerer
  | (Extract<ApprovalAnswerer, { kind: "human" }> &
      Readonly<{ mayManageAgent: boolean }>);

/** Host-attested zero-effect refusals, whether found at recheck or dispatch. */
export type ApprovalHostRefusal =
  | Readonly<{ kind: "refused"; reason: "not-granted" | "read-only" }>
  | Readonly<{
      kind: "refused";
      reason: "not-executed";
      refusalDetail: string;
      refusalCode?: typeof ApprovalRefusalCodeSchema.Type;
    }>
  | Readonly<{
      kind: "refused";
      reason: "unfinished";
      refusalDetail: string;
      refusalCode?: typeof ApprovalRefusalCodeSchema.Type;
    }>;
/** Mycelium owns admission; the ledger compares its opaque fence, never grant grammar. */
export type ApprovalAdmission =
  | Readonly<{ kind: "authorized"; authorityFence: string }>
  | ApprovalHostRefusal;
/** Host verdict outside App JSON: only an attested zero-effect refusal is denied. */
export type ApprovalDispatchCompletion =
  | Readonly<{ kind: "completed"; output: typeof Schema.Json.Type }>
  /**
   * The real price was above the limit this call ran under: nothing was held or
   * spent. The record becomes an ordinary card showing the new price. Only a
   * call with a limit.
   */
  | Readonly<{
      kind: "over_limit";
      priceMilliunits: number;
      /** What this call's finished parts already cost, whatever is answered. */
      spentMilliunits?: number;
    }>
  /**
   * The operation is still working: the ledger sends it again, under the same
   * record, after `retryAfterMs`. `detail` is what to say if it never finishes.
   */
  | Readonly<{
      kind: "pending";
      retryAfterMs: number;
      detail?: string;
      /**
       * The operation said it is working, not only that this ask could not be
       * made. The wait is counted from the first such answer.
       */
      working?: true;
    }>
  | ApprovalHostRefusal;
/** Host-only adapter to the existing operation door; not an Agent continuation. */
export type ApprovalApplyHost = Readonly<{
  /** Re-read requester grants and the operation fence immediately before dispatch. */
  recheck: (
    record: ApprovalRecord,
    input: typeof Schema.Json.Type,
  ) => Promise<ApprovalAdmission>;
  /** Attempt the admitted operation once through the existing host operation door. */
  dispatch: (
    request: Readonly<{
      record: ApprovalRecord;
      input: typeof Schema.Json.Type;
      /** The most this call may cost: the price its card showed. */
      limitMilliunits?: number;
    }>,
  ) => Promise<ApprovalDispatchCompletion>;
}>;
/** Why a host refused to stage a new record: plain words plus an optional typed cause. */
export type ApprovalAdmissionRefusal = Readonly<{
  refusalDetail: string;
  refusalCode?: typeof ApprovalRefusalCodeSchema.Type;
}>;
/** Only the submitting capability may attach evidence; never spread tool input here. */
export type ApprovalSubmitHost = ApprovalApplyHost &
  Readonly<{
    evidence?: ApprovalEvidence;
    /** Synchronously gates only a record this call would create, inside its transaction. */
    admitNew?: () => ApprovalAdmissionRefusal | null;
    /** Synchronously register a new record after its inserts, in the same transaction; never called for replay or joins. */
    onCreated?: (record: ApprovalRecord) => undefined;
  }>;
/** One waiting request, whole, as an eligible person may read it before deciding. */
export type ApprovalReviewCopy = Readonly<{
  kind: "review";
  record: ApprovalRecord;
  /** The exact bytes the approval would run. */
  inputJson: string;
  /** What an approval of this copy must carry. */
  fingerprint: string;
}>;
/** The result of applying one approved record. */
export type ApprovalApplyResult =
  | Readonly<{
      kind: "applied";
      record: ApprovalRecord;
      output: typeof Schema.Json.Type;
    }>
  /** Sent and still working; the home asks again until it settles. */
  | Readonly<{ kind: "waiting"; record: ApprovalRecord }>
  // Only `answer` says what stands: applying a write never does.
  | Omit<ApprovalRefusal, "stands">;

/**
 * How long a home keeps asking a working operation. Under the 30 minutes a
 * unit hold lasts, so nothing is given up while its credit is still held.
 */
const APPROVAL_WAIT_MS = 25 * 60_000;
/** A check that itself failed is tried again this much later. */
const RECHECK_MS = 30_000;
/** However soon an operation asks to be asked again, and however late. */
const askAfter = (ms: number): number => Math.min(Math.max(ms, 1_000), 60_000);

/** The initial owner-controlled wait duration; passing the deadline never approves. */
export const DEFAULT_APPROVAL_EXPIRY_MS = 24 * 60 * 60 * 1000;
const decodeRecord = Schema.decodeUnknownSync(
  Schema.fromJsonString(ApprovalRecordSchema),
  { onExcessProperty: "error" },
);
const encodeRecord = Schema.encodeSync(
  Schema.fromJsonString(ApprovalRecordSchema),
);
const decodeRow = Schema.decodeUnknownSync(
  Schema.Struct({ record_json: Schema.String }),
);
const decodeJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json));
const decodeRecordId = Schema.decodeUnknownSync(
  Schema.Struct({ record_id: ApprovalRecordSchema.fields.recordId }),
);

const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Json));
const decodePayload = Schema.decodeUnknownSync(
  Schema.Struct({
    input_json: Schema.String,
    output_json: Schema.NullOr(Schema.String),
  }),
);

const decodeWait = Schema.decodeUnknownSync(
  Schema.Struct({
    next_at: Schema.Int,
    deadline: Schema.Int,
    detail: Schema.NullOr(Schema.String),
    working: Schema.Int,
  }),
);

const encodeText = (text: string) => new TextEncoder().encode(text);

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** A refusal after the operation was already sent never says it did not run. */
function unfinished(
  refusal:
    ApprovalHostRefusal | Readonly<{ kind: "refused"; reason: "fenced" }>,
): Extract<ApprovalHostRefusal, { reason: "unfinished" }> {
  return {
    kind: "refused",
    reason: "unfinished",
    ...("refusalCode" in refusal && { refusalCode: refusal.refusalCode }),
    refusalDetail:
      "refusalDetail" in refusal
        ? refusal.refusalDetail.slice(0, 512)
        : refusal.reason === "read-only"
          ? "This Agent's access to the App is now read-only."
          : refusal.reason === "fenced"
            ? "This Agent's access changed while it was being made."
            : "This Agent no longer has access to the App.",
  };
}

/** SQLite lifecycle beside Mycelium. Native owner transactions serialize every transition. */
export class ApprovalLedger {
  private readonly homeKey: string;
  constructor(
    private readonly options: Readonly<{
      owner: WatchdogSqliteOwner;
      home: ApprovalHome;
      now: () => number;
      /** Host-private dispatch target, committed in the same SQLite transaction as the record. */
      persistIntent?: (record: ApprovalRecord) => undefined;
      /**
       * Admit an explicit credit retry against host-owned channel bindings and
       * capacity. Called after the answer CAS, inside the native transaction.
       * Check all places before reserving; a refusal must make no changes.
       * Team retries fail closed without this hook, even for Session copy:
       * inherited channel bindings are host-owned, not inferred from that copy.
       */
      admitRetry?: (record: ApprovalRecord) => ApprovalAdmissionRefusal | null;
      /**
       * Host-owned text a card shows beside the record, such as a terminal
       * command's review. It joins the fingerprint, so replacing it ends every
       * card that showed the old text. Never set it on a home that serves
       * `approvalsForPage`: a revision does not cover this text.
       */
      shownBeside?: (recordId: string) => string | null;
      /** Told after every Full access change: who, which Agent, on or off, and the per-App rules dropped. */
      audit?: (change: FullAccessChange) => void;
    }>,
  ) {
    this.homeKey = JSON.stringify([options.home.kind, options.home.id]);
    options.owner.sql.exec(ledgerSchema.createApprovalRules);
    options.owner.sql.exec(ledgerSchema.createApprovalRecords);
    // Migrate stored JSON through the ledger's native SQLite initialization path.
    // Current reads remain strict: the superseded key is removed, never dual-read.
    // Each update matches a row once and raises its revision: a page that still
    // shows the earlier request must read it again before it can approve.
    options.owner.sql.exec(
      "UPDATE approval_records SET record_json = json_remove(json_set(record_json, '$.description.subject', json_extract(record_json, '$.description.app'), '$.revision', json_extract(record_json, '$.revision') + 1), '$.description.app') WHERE json_type(record_json, '$.description.app') IS NOT NULL AND json_type(record_json, '$.description.subject') IS NULL",
    );
    // Subjects written before `origin` existed: Hub's own publications and
    // builds are host copy, every other module's subject came from an App.
    options.owner.sql.exec(
      "UPDATE approval_records SET record_json = json_set(record_json, '$.description.subject.origin', CASE json_extract(record_json, '$.module') WHEN 'git.team.apps' THEN 'host' WHEN 'apps.build' THEN 'host' ELSE 'app' END, '$.revision', json_extract(record_json, '$.revision') + 1) WHERE json_type(record_json, '$.description.subject') = 'object' AND json_type(record_json, '$.description.subject.origin') IS NULL",
    );
    options.owner.sql.exec(ledgerSchema.createApprovalRecordsByState);
    options.owner.sql.exec(ledgerSchema.createApprovalPrices);
    options.owner.sql.exec(ledgerSchema.createApprovalPayloads);
    options.owner.sql.exec(ledgerSchema.createApprovalWaits);
    options.owner.sql.exec(ledgerSchema.createApprovalCommands);
    options.owner.sql.exec(ledgerSchema.createApprovalDeliveryWork);
    options.owner.sql.exec(ledgerSchema.createApprovalHolds);
    options.owner.sql.exec(ledgerSchema.createApprovalDeliveries);
  }

  /** Bound control surface; null identity means membership is gone, never an impersonated key. */
  capability(
    host: Readonly<{
      actor: (
        record: ApprovalRecord | null,
      ) => Promise<ApprovalAnswerer | null>;
      decision: (recordId: string) => Promise<void>;
      /** Team homes: the setter's authority over this exact rule. Without it a Team rule write is refused. */
      setter?: (rule: AutoApproveInput) => Promise<ApprovalRuleSetter | null>;
    }>,
  ): Approvals {
    const requireMember = (actor: ApprovalAnswerer | null) => {
      if (actor?.kind !== "human")
        throw new Error("Approval read requires a current member");
    };
    const get: Approvals["get"] = async (raw) => {
      const { recordId, readsPrice } = Schema.decodeUnknownSync(
        ApprovalGetInputSchema,
        {
          onExcessProperty: "error",
        },
      )(raw);
      const record = this.get(recordId);
      const actor = await host.actor(record);
      requireMember(actor);
      return record === null ? null : view(record, actor, readsPrice === true);
    };
    const ruleSetter = async (
      rule: AutoApproveInput,
    ): Promise<ApprovalRuleSetter | null> => {
      if (this.options.home.kind === "team")
        return host.setter === undefined ? null : host.setter(rule);
      return host.actor(null);
    };
    // Whoever may give an App's Always allow may also take it back.
    const withRights = async (
      state: FullAccessState,
    ): Promise<FullAccessState> => ({
      ...state,
      exceptions: await Promise.all(
        state.exceptions.map(async (exception) => {
          if (!exception.enabled || exception.scope !== "agent")
            return exception;
          const rule: AutoApproveInput = {
            scope: { agentId: state.agentId },
            family: { module: exception.module, access: exception.access },
            enabled: false,
          };
          return this.canManagePolicy(rule, await ruleSetter(rule))
            ? { ...exception, canAskFirst: true }
            : exception;
        }),
      ),
    });
    // Rights are recomputed for the holder: the narrow rule this record offers.
    const view = async (
      record: ApprovalRecord,
      actor: ApprovalAnswerer | null,
      readsPrice = false,
    ): Promise<ApprovalView> => {
      requireMember(actor);
      record = this.get(record.recordId) ?? record;
      const rule: AutoApproveInput = {
        scope: { agentId: record.requester.agentId },
        family: { module: record.module, access: record.access },
        enabled: true,
      };
      const mayReview = this.eligible(actor);
      const description = { ...record.description };
      if (!mayReview) {
        delete description.fields;
        delete description.omittedFields;
      }
      const canAnswer =
        (record.state === "pending" || approvalNeedsCredit(record)) &&
        mayReview;
      const price =
        canAnswer && readsPrice ? this.limit(record.recordId) : undefined;
      return {
        record: mayReview ? record : { ...record, description },
        ...(price !== undefined && { priceMilliunits: price }),
        fingerprint: canAnswer ? await this.fingerprint(record) : null,
        inputJson: mayReview ? this.payload(record.recordId).input_json : null,
        canAnswer,
        canSetAutoApprove: this.canManagePolicy(rule, await ruleSetter(rule)),
      };
    };
    return {
      get,
      list: async (raw) => {
        const input = Schema.decodeUnknownSync(ApprovalListInputSchema, {
          onExcessProperty: "error",
        })(raw);
        requireMember(await host.actor(null));
        const limit = input.limit ?? 100;
        const wanted = listedState(input.state, this.options.now());
        const filters: string[] = [];
        const values: string[] = [];
        if (input.requesterSession !== undefined) {
          filters.push(
            "json_extract(record_json, '$.requester.agentId') = ?",
            "json_extract(record_json, '$.requester.sessionId') = ?",
          );
          values.push(
            input.requesterSession.agentId,
            input.requesterSession.sessionId,
          );
        }
        if (input.refusalCode !== undefined) {
          filters.push("json_extract(record_json, '$.refusalCode') = ?");
          values.push(input.refusalCode);
        }
        const filtered =
          filters.length === 0 ? "" : " AND " + filters.join(" AND ");
        const rows = this.options.owner.sql
          .exec(
            `SELECT record_json FROM approval_records WHERE home_key = ? AND record_id > ?${wanted.sql}${filtered} ORDER BY record_id LIMIT ?`,
            this.homeKey,
            input.cursor ?? "",
            ...wanted.values,
            ...values,
            limit + 1,
          )
          .toArray()
          .map((raw) => decodeRecord(decodeRow(raw).record_json));
        const page = rows.slice(0, limit);
        const records = page.flatMap((record) => {
          const current = this.get(record.recordId);
          return current === null ||
            (input.state !== undefined && current.state !== input.state)
            ? []
            : [current];
        });
        const items = await Promise.all(
          records.map(async (record) => {
            const actor = await host.actor(record);
            requireMember(actor);
            return view(record, actor, input.readsPrice === true);
          }),
        );
        const last = page.at(-1);
        return {
          items,
          nextCursor:
            rows.length > limit && last !== undefined ? last.recordId : null,
        };
      },
      answer: async (raw) => {
        const input = Schema.decodeUnknownSync(ApprovalAnswerInputSchema, {
          onExcessProperty: "error",
        })(raw);
        const result = await this.answer(
          input,
          await host.actor(this.get(input.recordId)),
        );
        if (result.kind === "refused") return result;
        // The native home must persist/wake its own apply and message work.
        // A missing or failed host callback is never treated as applied work.
        await host.decision(result.record.recordId);
        const view = await get({ recordId: result.record.recordId });
        if (view === null) throw new Error("Answered approval disappeared");
        return { kind: "answered", view };
      },
      setAutoApprove: async (raw) => {
        const rule = Schema.decodeUnknownSync(AutoApproveInputSchema, {
          onExcessProperty: "error",
        })(raw);
        return this.setAutoApprove(rule, await ruleSetter(rule));
      },
      getFullAccess: async (raw) => {
        const { agentId } = Schema.decodeUnknownSync(FullAccessGetInputSchema, {
          onExcessProperty: "error",
        })(raw);
        requireMember(await host.actor(null));
        const setter = await ruleSetter(fullAccessRules(agentId, true)[0]);
        return withRights(this.fullAccessState(agentId, setter));
      },
      setFullAccess: async (raw) => {
        const { agentId, enabled } = Schema.decodeUnknownSync(
          FullAccessSetInputSchema,
          { onExcessProperty: "error" },
        )(raw);
        const setter = await ruleSetter(fullAccessRules(agentId, enabled)[0]);
        const result = this.setFullAccess(agentId, enabled, setter);
        return result.kind === "refused"
          ? result
          : { ...result, state: await withRights(result.state) };
      },
    };
  }

  private eligible(
    actor: ApprovalAnswerer | null,
  ): actor is Extract<ApprovalAnswerer, { kind: "human" }> {
    return (
      actor?.kind === "human" &&
      !actor.actingForAgent &&
      actor.mayUseOperation &&
      (this.options.home.kind !== "oyster" || actor.role === "owner")
    );
  }

  /** Normal tool admission returns pending immediately, or applies policy approval inline. */
  async submit(
    input: ApprovalRequest,
    host: ApprovalSubmitHost,
  ): Promise<PendingApproval | ApprovalApplyResult> {
    const staged = await this.request(
      input,
      host.evidence,
      host.admitNew,
      host.onCreated,
    );
    if (staged.kind === "refused") return staged;
    const { record } = staged;
    // Only this call's own policy approval applies inline. Every other
    // approved record is applied by the home's work loop, never by a retry.
    if (staged.created && record.state === "approved")
      return this.apply(record.recordId, host);
    return this.outcome(record);
  }

  /** A retried request's current outcome, without claiming any work. */
  outcome(record: ApprovalRecord): PendingApproval | ApprovalApplyResult {
    switch (record.state) {
      case "requested":
      case "pending":
      case "approved":
      case "claimed":
        return {
          kind: "pending_approval",
          recordId: record.recordId,
          description: record.description,
        };
      case "waiting":
        return { kind: "waiting", record };
      case "applied": {
        // A human-approved result went to the call that waited for it.
        if (record.by?.kind !== "policy")
          return { kind: "refused", reason: "already-answered" };
        const output = this.payload(record.recordId).output_json;
        if (output === null)
          throw new Error("Applied approval has no recorded output");
        return { kind: "applied", record, output: decodeJson(output) };
      }
      case "denied":
      case "withdrawn":
        return this.refusedResult(record);
      case "expired":
        return { kind: "refused", reason: "expired" };
      case "outcome_unknown":
        return { kind: "refused", reason: "outcome-unknown" };
    }
  }

  /**
   * Stage one stable intended effect. Duplicate identities never create
   * another action; created says whether this call staged the record.
   */
  async request(
    input: ApprovalRequest,
    evidence?: ApprovalEvidence,
    admitNew?: ApprovalSubmitHost["admitNew"],
    onCreated?: ApprovalSubmitHost["onCreated"],
  ): Promise<
    | Readonly<{ kind: "record"; record: ApprovalRecord; created: boolean }>
    | ApprovalRefusal
  > {
    // Preserve the reviewed identity, authority and payload across the digest await.
    const request = structuredClone(input);
    if (request.requireHumanApproval && request.prefixPolicyApproved)
      throw new Error("A human-required request cannot be policy-approved");
    const attachments =
      evidence === undefined
        ? {}
        : {
            evidence: Schema.decodeUnknownSync(ApprovalEvidenceSchema, {
              onExcessProperty: "error",
            })(structuredClone(evidence)),
          };
    decodeJson(request.inputJson);
    const bytes = new TextEncoder().encode(request.inputJson);
    const [recordId, inputSha256] = await Promise.all([
      sha256(
        new TextEncoder().encode(
          JSON.stringify([
            this.homeKey,
            request.requester.principalId,
            request.requester.sessionId,
            request.module,
            request.operation,
            request.idempotencyKey,
          ]),
        ),
      ),
      sha256(bytes),
    ]);
    return this.options.owner.transactionSync(() => {
      const existing = this.get(recordId);
      if (existing !== null) {
        if (
          existing.description.inputSha256 !== inputSha256 ||
          existing.authorityFence !== request.authorityFence ||
          (request.requireHumanApproval && existing.by?.kind === "policy") ||
          JSON.stringify(existing.evidence ?? []) !==
            JSON.stringify(attachments.evidence ?? [])
        )
          return { kind: "refused", reason: "identity-conflict" };
        return { kind: "record", record: existing, created: false };
      }
      const open = this.openDuplicate(request, inputSha256);
      if (open !== null)
        return { kind: "record", record: open, created: false };
      if (request.onePendingPerAgent && request.requester.agentId !== null) {
        const pending = this.options.owner.sql
          .exec(
            "SELECT record_id FROM approval_records WHERE home_key=? AND json_extract(record_json, '$.requester.agentId')=? AND json_extract(record_json, '$.module')=? AND json_extract(record_json, '$.state') IN ('pending','approved','claimed','waiting') ORDER BY record_id LIMIT 1",
            this.homeKey,
            request.requester.agentId,
            request.module,
          )
          .toArray()[0];
        if (pending !== undefined) {
          const existing = this.get(decodeRecordId(pending).record_id);
          if (
            existing !== null &&
            ["pending", "approved", "claimed", "waiting"].includes(
              existing.state,
            )
          )
            return {
              kind: "refused",
              reason: "pending",
              refusalDetail:
                "This Agent already has a request waiting for approval or running.",
            };
        }
      }
      const uncertain = this.uncertainAppWrite(request, inputSha256);
      if (uncertain !== null)
        return { kind: "record", record: uncertain, created: false };
      const now = this.options.now();
      const autoApproved =
        request.prefixPolicyApproved === true ||
        (!request.requireHumanApproval &&
          this.selectAutoApprove({
            agentId: request.requester.agentId,
            module: request.module,
            access: request.access,
          }));
      // Only a record that will wait for a person counts against a pending cap.
      const admission = autoApproved ? null : (admitNew?.() ?? null);
      if (admission !== null)
        return { kind: "refused", reason: "pending", ...admission };
      let description: ApprovalRecord["description"] = {
        title: (request.module + "." + request.operation).slice(0, 512),
        inputBytes: bytes.length,
        inputSha256,
      };
      if (request.source !== undefined)
        description = { ...description, source: request.source };
      if (request.summary !== undefined)
        description = { ...description, summary: request.summary };
      const price = autoApproved ? undefined : request.priceMilliunits;
      const said = price === undefined ? undefined : priceLine(price);
      if (said !== undefined)
        description = {
          ...description,
          summary: withPrice(said, request.summary ?? ""),
        };
      if (request.fields !== undefined) {
        description = {
          ...description,
          fields: request.fields.slice(0, 16).map(({ label, value }) => ({
            label: label.length <= 40 ? label : `${label.slice(0, 39)}…`,
            value: value.length <= 160 ? value : `${value.slice(0, 159)}…`,
          })),
        };
        if (request.fields.length > 16)
          description = {
            ...description,
            omittedFields: request.fields.length - 16,
          };
      }
      const record = Schema.decodeUnknownSync(ApprovalRecordSchema, {
        onExcessProperty: "error",
      })({
        recordId,
        requester: request.requester,
        module: request.module,
        operation: request.operation,
        access: request.access,
        description:
          request.subject === undefined
            ? description
            : { ...description, subject: request.subject },
        ...attachments,
        authorityFence: request.authorityFence,
        reversibility: request.reversibility,
        state: autoApproved ? "approved" : "pending",
        by: autoApproved ? { kind: "policy" } : null,
        reason: null,
        requestedAt: now,
        expiresAt: request.expiresAt ?? now + DEFAULT_APPROVAL_EXPIRY_MS,
        updatedAt: now,
        revision: 1,
      });
      this.options.persistIntent?.(record);
      this.options.owner.sql.exec(
        "INSERT INTO approval_records (home_key, record_id, record_json) VALUES (?, ?, ?)",
        this.homeKey,
        recordId,
        encodeRecord(record),
      );
      this.options.owner.sql.exec(
        "INSERT INTO approval_payloads (home_key, record_id, input_json) VALUES (?, ?, ?)",
        this.homeKey,
        recordId,
        request.inputJson,
      );
      if (price !== undefined && said !== undefined)
        this.savePrice(recordId, price, said);
      if (request.commandId !== undefined)
        this.recordAskingWork(recordId, request.commandId);
      onCreated?.(record);
      return { kind: "record", record, created: true };
    });
  }

  private savePrice(recordId: string, price: number, line: string): void {
    this.options.owner.sql.exec(
      "INSERT INTO approval_prices (home_key, record_id, price, line) VALUES (?, ?, ?, ?) ON CONFLICT (home_key, record_id) DO UPDATE SET price = excluded.price, line = excluded.line",
      this.homeKey,
      recordId,
      price,
      line,
    );
  }

  private cardPrice(recordId: string) {
    const raw = this.options.owner.sql
      .exec(
        "SELECT price, line FROM approval_prices WHERE home_key = ? AND record_id = ?",
        this.homeKey,
        recordId,
      )
      .toArray()[0];
    return raw === undefined
      ? undefined
      : Schema.decodeUnknownSync(
          Schema.Struct({ price: Schema.Int, line: Schema.String }),
        )(raw);
  }

  /** The most an approved record's call may cost: the price its card showed. */
  private limit(recordId: string): number | undefined {
    return this.cardPrice(recordId)?.price;
  }

  /**
   * The real price passed what was approved and nothing was held: the same
   * record is a card again, with the new price and a full day to answer it.
   */
  private askAfterAll(
    sent: ApprovalRecord,
    priceMilliunits: number,
    spentMilliunits?: number,
  ): ApprovalApplyResult {
    if (this.limit(sent.recordId) === undefined)
      throw new Error("A call without a limit cannot go over it");
    // A person's Try again reuses the original allowance, never a new quote.
    if (sent.creditRetry !== undefined)
      return this.finishDenied(sent, {
        kind: "refused",
        reason: "not-executed",
        refusalDetail:
          "The price is above the amount you approved. This retry did not run.",
      });
    return this.options.owner.transactionSync(() => {
      const current = this.get(sent.recordId);
      if (current?.state !== sent.state || current.revision !== sent.revision)
        return { kind: "refused", reason: "outcome-unknown" };
      this.forgetWait(sent.recordId);
      const shown = this.cardPrice(sent.recordId);
      const line = priceLine(priceMilliunits, shown?.price, spentMilliunits);
      const summary = current.description.summary ?? "";
      this.savePrice(sent.recordId, priceMilliunits, line);
      const now = this.options.now();
      this.save({
        ...current,
        description: {
          ...current.description,
          summary: withPrice(
            line,
            shown === undefined ? summary : summary.slice(shown.line.length),
          ),
        },
        state: "pending",
        by: null,
        updatedAt: now,
        expiresAt: now + DEFAULT_APPROVAL_EXPIRY_MS,
        revision: current.revision + 1,
      });
      return { kind: "refused", reason: "pending" };
    });
  }

  /**
   * A fresh tool identity asking for the same App write while one is still
   * open joins that record: a person sees one card, never a stack of copies.
   * A policy-approved record is applying inside its own call, so it is never
   * joined until it waits: asking again then would pay for the work twice.
   */
  private openDuplicate(
    request: ApprovalRequest,
    inputSha256: string,
  ): ApprovalRecord | null {
    if (
      this.options.home.kind !== "team" ||
      request.subject === undefined ||
      request.requester.sessionId === null
    )
      return null;
    const rows = this.options.owner.sql
      .exec(
        "SELECT record_id FROM approval_records WHERE home_key = ? AND json_extract(record_json, '$.state') IN ('requested', 'pending', 'approved', 'claimed', 'waiting') AND (json_extract(record_json, '$.by.kind') IS NOT 'policy' OR json_extract(record_json, '$.state') = 'waiting') AND json_extract(record_json, '$.requester.principalId') = ? AND json_extract(record_json, '$.requester.agentId') IS ? AND json_extract(record_json, '$.requester.sessionId') = ? AND json_extract(record_json, '$.module') = ? AND json_extract(record_json, '$.operation') = ? AND json_extract(record_json, '$.access') = ? AND json_extract(record_json, '$.authorityFence') = ? AND json_extract(record_json, '$.description.inputSha256') = ? ORDER BY record_id LIMIT 1",
        this.homeKey,
        request.requester.principalId,
        request.requester.agentId,
        request.requester.sessionId,
        request.module,
        request.operation,
        request.access,
        request.authorityFence,
        inputSha256,
      )
      .toArray();
    const [row] = rows;
    if (row === undefined) return null;
    // A pending record past its deadline expires on read and is not open.
    const record = this.get(decodeRecordId(row).record_id);
    return record !== null &&
      (record.state === "pending" ||
        record.state === "approved" ||
        record.state === "claimed" ||
        record.state === "waiting" ||
        record.state === "requested")
      ? record
      : null;
  }

  /** A fresh tool identity cannot authorize repeating an uncertain or credit-refused App write. */
  private uncertainAppWrite(
    request: ApprovalRequest,
    inputSha256: string,
  ): ApprovalRecord | null {
    if (
      this.options.home.kind !== "team" ||
      request.subject === undefined ||
      request.requester.sessionId === null
    )
      return null;
    const previous = this.options.owner.sql
      .exec(
        "SELECT record_json FROM approval_records WHERE home_key = ? AND (json_extract(record_json, '$.state') = 'outcome_unknown' OR (json_extract(record_json, '$.state') = 'denied' AND (json_extract(record_json, '$.refusalCode') = 'credit_required' OR json_type(record_json, '$.creditRetry') IS NOT NULL))) AND json_extract(record_json, '$.requester.principalId') = ? AND json_extract(record_json, '$.requester.agentId') IS ? AND json_extract(record_json, '$.requester.sessionId') = ? AND json_extract(record_json, '$.module') = ? AND json_extract(record_json, '$.operation') = ? AND json_extract(record_json, '$.access') = ? AND json_extract(record_json, '$.authorityFence') = ? AND json_extract(record_json, '$.description.inputSha256') = ? LIMIT 1",
        this.homeKey,
        request.requester.principalId,
        request.requester.agentId,
        request.requester.sessionId,
        request.module,
        request.operation,
        request.access,
        request.authorityFence,
        inputSha256,
      )
      .toArray()[0];
    return previous === undefined
      ? null
      : decodeRecord(decodeRow(previous).record_json);
  }

  /** Everything a card shows for one record, in the one form the fingerprint covers. */
  private shown(record: ApprovalRecord): string {
    return JSON.stringify([
      this.homeKey,
      encodeRecord(record),
      this.payload(record.recordId).input_json,
      this.options.shownBeside?.(record.recordId) ?? null,
    ]);
  }

  /** What an approval of exactly this record must carry, for a card the host posts. */
  fingerprint(record: ApprovalRecord): Promise<string> {
    return sha256(encodeText(this.shown(record)));
  }

  /** Read one answerable request in full, for a surface without a member capability. */
  async review(
    recordId: string,
    actor: ApprovalAnswerer | null,
  ): Promise<ApprovalReviewCopy | ApprovalRefusal> {
    if (!this.eligible(actor))
      return { kind: "refused", reason: "not-eligible" };
    const record = this.get(recordId);
    if (record === null) return { kind: "refused", reason: "not-found" };
    if (record.state === "expired")
      return { kind: "refused", reason: "expired" };
    if (record.state !== "pending" && !approvalNeedsCredit(record))
      return { kind: "refused", reason: "already-answered" };
    return {
      kind: "review",
      record,
      inputJson: this.payload(recordId).input_json,
      fingerprint: await this.fingerprint(record),
    };
  }

  /**
   * Answering is revision-pinned and never changes the requester's underlying
   * grants. An approval must also carry the fingerprint of what was shown.
   */
  async answer(
    input: ApprovalAnswerInput,
    actor: ApprovalAnswerer | null,
  ): Promise<
    Readonly<{ kind: "answered"; record: ApprovalRecord }> | ApprovalRefusal
  > {
    if (!this.eligible(actor))
      return { kind: "refused", reason: "not-eligible" };
    if (input.decision !== "deny" && input.denialNote !== undefined)
      return { kind: "refused", reason: "not-eligible" };
    const read = this.get(input.recordId);
    const shown = read === null ? null : this.shown(read);
    const matches =
      shown !== null && input.fingerprint === (await sha256(encodeText(shown)));
    return this.options.owner.transactionSync(() => {
      const record = this.get(input.recordId);
      if (record === null) return { kind: "refused", reason: "not-found" };
      if (record.state === "expired")
        return { kind: "refused", reason: "expired" };
      const needsCredit = approvalNeedsCredit(record);
      // This ended record admits only Try again; an old Deny button must not
      // erase its credit barrier and let policy auto-approval repeat the work.
      if (
        record.state !== "pending" &&
        !(needsCredit && input.decision === "approve")
      )
        return {
          kind: "refused",
          reason: "already-answered",
          stands: standing(record),
        };
      if (record.revision !== input.expectedRevision)
        return { kind: "refused", reason: "stale-revision" };
      // The digest was awaited: what it covered must still be what is stored.
      if (
        input.decision === "approve" &&
        (!matches || this.shown(record) !== shown)
      )
        return { kind: "refused", reason: "stale-revision" };
      const retrying = needsCredit && input.decision === "approve";
      if (retrying) {
        if ((record.creditRetry ?? 0) >= Number.MAX_SAFE_INTEGER)
          return { kind: "refused", reason: "not-eligible" };
        if (
          this.options.home.kind === "team" &&
          this.options.admitRetry === undefined
        )
          return { kind: "refused", reason: "not-eligible" };
        const refusal = this.options.admitRetry?.(record) ?? null;
        if (refusal !== null)
          return { kind: "refused", reason: "pending", ...refusal };
      }
      const answered: ApprovalRecord = {
        ...(needsCredit
          ? Struct.omit(record, ["refusalCode", "refusalDetail", "denialNote"])
          : record),
        ...(retrying && { creditRetry: (record.creditRetry ?? 0) + 1 }),
        state: input.decision === "approve" ? "approved" : "denied",
        reason: input.decision === "approve" ? null : "declined",
        by: { kind: "human", memberId: actor.memberId },
        revision: record.revision + 1,
        updatedAt: this.options.now(),
      };
      const result =
        input.decision === "deny" && input.denialNote !== undefined
          ? { ...answered, denialNote: input.denialNote }
          : answered;
      this.save(result);
      if (retrying) {
        this.forgetWait(record.recordId);
        this.options.owner.sql.exec(
          "UPDATE approval_payloads SET output_json = NULL WHERE home_key = ? AND record_id = ?",
          this.homeKey,
          record.recordId,
        );
        this.options.owner.sql.exec(
          "INSERT INTO approval_deliveries (home_key, record_id, state, attempts, next_at) VALUES (?, ?, 'owed', 0, 0) ON CONFLICT (home_key, record_id) DO UPDATE SET state = 'owed', attempts = 0, next_at = 0, cause = NULL",
          this.homeKey,
          record.recordId,
        );
        this.options.owner.sql.exec(
          "INSERT INTO approval_holds (home_key, record_id, state, attempts, next_at) VALUES (?, ?, 'held', 0, 0) ON CONFLICT (home_key, record_id) DO UPDATE SET state = 'held', attempts = 0, next_at = 0",
          this.homeKey,
          record.recordId,
        );
      }
      return { kind: "answered", record: result };
    });
  }

  /** Policy changes are attributed; an Agent can never enable its own writes. */
  setAutoApprove(
    input: AutoApproveInput,
    setter: ApprovalRuleSetter | null,
  ): Readonly<{ kind: "updated"; rule: AutoApproveInput }> | ApprovalRefusal {
    const rule = Schema.decodeUnknownSync(AutoApproveInputSchema, {
      onExcessProperty: "error",
    })(input);
    if (!this.canManagePolicy(rule, setter) || setter?.kind !== "human")
      return { kind: "refused", reason: "not-eligible" };
    this.options.owner.sql.exec(
      "INSERT INTO approval_rules (home_key, rule_key, agent_id, module_id, access_class, enabled, set_by, set_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (home_key, rule_key) DO UPDATE SET enabled = excluded.enabled, set_by = excluded.set_by, set_at = excluded.set_at",
      this.homeKey,
      JSON.stringify([
        rule.scope.agentId,
        rule.family.module,
        rule.family.access,
      ]),
      rule.scope.agentId,
      rule.family.module,
      rule.family.access,
      rule.enabled ? 1 : 0,
      setter.memberId,
      this.options.now(),
    );
    return { kind: "updated", rule };
  }

  /**
   * One Agent's Full access is the pair of Agent-wide rules (every App, write
   * and external), as `selectAutoApprove` would read them. Per-App rules are
   * reported apart as exceptions: someone with agent.manage may add one later,
   * and it must neither hide nor fake the switch.
   */
  fullAccess(agentId: string): boolean {
    return (["write", "external"] as const).every((access) => {
      const wide = this.options.owner.sql
        .exec(
          "SELECT enabled FROM approval_rules WHERE home_key = ? AND access_class = ? AND module_id IS NULL AND (agent_id IS NULL OR agent_id = ?) ORDER BY (agent_id IS NOT NULL) DESC LIMIT 1",
          this.homeKey,
          access,
          agentId,
        )
        .toArray()[0];
      return wide === undefined
        ? defaultAutoApprove[this.options.home.kind]
        : Schema.decodeUnknownSync(
            Schema.Struct({ enabled: Schema.Literals([0, 1]) }),
          )(wide).enabled === 1;
    });
  }

  /** This Agent's own per-App rules, in a stable order. */
  private exceptions(agentId: string): FullAccessState["exceptions"] {
    return this.options.owner.sql
      .exec(
        "SELECT agent_id, module_id, access_class, enabled, (SELECT json_extract(record_json, '$.description.subject.displayName') FROM approval_records WHERE approval_records.home_key = approval_rules.home_key AND json_extract(record_json, '$.module') = module_id ORDER BY json_extract(record_json, '$.updatedAt') DESC LIMIT 1) AS name FROM approval_rules WHERE home_key = ? AND (agent_id = ? OR agent_id IS NULL) AND module_id IS NOT NULL ORDER BY module_id, access_class, agent_id IS NULL",
        this.homeKey,
        agentId,
      )
      .toArray()
      .map((raw) => {
        const row = Schema.decodeUnknownSync(
          Schema.Struct({
            agent_id: Schema.NullOr(Schema.String),
            module_id: Schema.String,
            access_class: ApprovalAccessSchema,
            enabled: Schema.Literals([0, 1]),
            name: Schema.NullOr(Schema.String),
          }),
        )(raw);
        const rule = {
          module: row.module_id,
          access: row.access_class,
          enabled: row.enabled === 1,
          scope: row.agent_id === null ? ("home" as const) : ("agent" as const),
        };
        return row.name === null ? rule : { ...rule, name: row.name };
      });
  }

  private fullAccessState(
    agentId: string,
    setter: ApprovalRuleSetter | null,
  ): FullAccessState {
    return {
      agentId,
      enabled: this.fullAccess(agentId),
      exceptions: this.exceptions(agentId),
      canSet: this.canManagePolicy(fullAccessRules(agentId, true)[0], setter),
    };
  }

  /**
   * Set both Agent-wide rules together. On drops that Agent's per-App rules.
   * Off drops its per-App "yes" rules and its Agent-wide rows; an explicit
   * "no" row is written only when a home-wide rule or default would otherwise
   * leave it on. Only a human who may manage the whole home sets it. The
   * change is reported to the host's audit with what it dropped.
   */
  setFullAccess(
    agentId: string,
    enabled: boolean,
    setter: ApprovalRuleSetter | null,
  ): Readonly<{ kind: "updated"; state: FullAccessState }> | ApprovalRefusal {
    const rules = fullAccessRules(agentId, enabled);
    if (!this.canManagePolicy(rules[0], setter) || setter?.kind !== "human")
      return { kind: "refused", reason: "not-eligible" };
    const dropped = this.options.owner.transactionSync(() => {
      const gone = this.exceptions(agentId).filter(
        (rule) => rule.scope === "agent" && (enabled || rule.enabled),
      );
      this.options.owner.sql.exec(
        enabled
          ? "DELETE FROM approval_rules WHERE home_key = ? AND agent_id = ? AND module_id IS NOT NULL"
          : "DELETE FROM approval_rules WHERE home_key = ? AND agent_id = ? AND (module_id IS NULL OR enabled = 1)",
        this.homeKey,
        agentId,
      );
      if (enabled) for (const rule of rules) this.setAutoApprove(rule, setter);
      else if (this.fullAccess(agentId))
        for (const rule of rules) this.setAutoApprove(rule, setter);
      return gone;
    });
    this.options.audit?.({
      memberId: setter.memberId,
      agentId,
      enabled,
      dropped,
    });
    return { kind: "updated", state: this.fullAccessState(agentId, setter) };
  }

  /** The Agent is gone: its rules go with it, so a reused id never inherits them. */
  private deleteAgentRules(agentId: string): void {
    this.options.owner.sql.exec(
      "DELETE FROM approval_rules WHERE home_key = ? AND agent_id = ?",
      this.homeKey,
      agentId,
    );
  }

  /**
   * Team: a rule for one Agent and one module needs live use of that family
   * and agent.manage on that Agent; any wider rule is the owner's alone.
   * Oyster and Local rules are owner-only.
   */
  private canManagePolicy(
    rule: AutoApproveInput,
    setter: ApprovalRuleSetter | null,
  ): boolean {
    if (setter?.kind !== "human" || setter.actingForAgent) return false;
    if (this.options.home.kind !== "team") return setter.role === "owner";
    const narrow = rule.scope.agentId !== null && rule.family.module !== null;
    return narrow
      ? setter.mayUseOperation &&
          "mayManageAgent" in setter &&
          setter.mayManageAgent
      : setter.role === "owner";
  }

  /** Pure policy selection: no record, claim, dispatch, grant widening or containment choice. */
  selectAutoApprove(query: AutoApproveQuery): boolean {
    // Agent-specific policy wins over the home; within a scope, a module narrows all modules.
    const raw = this.options.owner.sql
      .exec(
        "SELECT enabled FROM approval_rules WHERE home_key = ? AND access_class = ? AND (agent_id IS NULL OR agent_id = ?) AND (module_id IS NULL OR module_id = ?) ORDER BY (agent_id IS NOT NULL) DESC, (module_id IS NOT NULL) DESC LIMIT 1",
        this.homeKey,
        query.access,
        query.agentId,
        query.module,
      )
      .toArray()[0];
    if (raw === undefined) return defaultAutoApprove[this.options.home.kind];
    return (
      Schema.decodeUnknownSync(
        Schema.Struct({ enabled: Schema.Literals([0, 1]) }),
      )(raw).enabled === 1
    );
  }

  /**
   * End a request its host can no longer run, in the host's own words. An
   * approval of it would be refused, so it does not stay on screen.
   */
  end(recordId: string, refusalDetail: string): void {
    this.options.owner.transactionSync(() => {
      const record = this.get(recordId);
      if (record?.state !== "pending" && record?.state !== "approved") return;
      this.save({
        ...record,
        state: "denied",
        reason: "not-executed",
        refusalDetail,
        updatedAt: this.options.now(),
        revision: record.revision + 1,
      });
    });
  }

  /** End an unclaimed call, keeping its decision and why it could not run. */
  withdraw(
    recordId: string,
    cause: "call-ended" | "restarted" = "call-ended",
  ): void {
    this.options.owner.transactionSync(() => {
      const record = this.get(recordId);
      if (
        record === null ||
        (record.state !== "pending" &&
          record.state !== "approved" &&
          !approvalNeedsCredit(record))
      )
        return;
      if (
        record.state === "approved" ||
        approvalNeedsCredit(record) ||
        cause === "restarted"
      ) {
        this.save({
          ...record,
          state: "withdrawn",
          reason: "not-executed",
          withdrawalCause: cause,
          refusalDetail:
            cause === "restarted"
              ? "The server restarted before the waiting action could run."
              : "The waiting call ended before the action could run.",
          updatedAt: this.options.now(),
          revision: record.revision + 1,
        });
        return;
      }
      this.save({
        ...record,
        state: "expired",
        reason: "expired",
        updatedAt: this.options.now(),
        revision: record.revision + 1,
      });
    });
  }

  /**
   * Native boot of a home whose requests wait inside a live call (Oyster):
   * the calls that waited died with their isolate. A Team may select only its
   * call-scoped module; other parked requests retain their own lifecycle.
   */
  withdrawWaiting(module?: string): number {
    const decode = Schema.decodeUnknownSync(
      Schema.Struct({ record_id: ApprovalRecordSchema.fields.recordId }),
    );
    const rows = this.options.owner.sql
      .exec(
        `SELECT record_id FROM approval_records WHERE home_key = ? AND json_extract(record_json, '$.state') IN ('pending', 'approved')${module === undefined ? "" : " AND json_extract(record_json, '$.module') = ?"} ORDER BY record_id LIMIT 100`,
        this.homeKey,
        ...(module === undefined ? [] : [module]),
      )
      .toArray();
    for (const row of rows) this.withdraw(decode(row).record_id, "restarted");
    return rows.length;
  }

  /**
   * The person cancelled or deleted a Session: its unanswered requests made up
   * to `before` end with it and owe the Agent no follow-up. One bounded batch;
   * a caller repeats until it returns 0.
   */
  withdrawForSession(sessionId: string, before: number): number {
    return this.withdrawMatching(
      "json_extract(record_json, '$.requester.sessionId') = ? AND json_extract(record_json, '$.requestedAt') <= ?",
      sessionId,
      before,
    );
  }

  /**
   * One Agent command was cancelled. A card a second command joined stays until
   * every command that asked for it has been cancelled; a card only this command
   * wanted ends, silently. Other Sessions' and commands' cards are untouched.
   * One bounded batch; a caller repeats until it returns 0.
   */
  withdrawForCommand(sessionId: string, commandId: string): number {
    const decode = Schema.decodeUnknownSync(
      Schema.Struct({ record_id: ApprovalRecordSchema.fields.recordId }),
    );
    const rows = this.options.owner.sql
      .exec(
        "SELECT c.record_id AS record_id FROM approval_commands c JOIN approval_records r ON r.home_key = c.home_key AND r.record_id = c.record_id WHERE c.home_key = ? AND c.command_id = ? AND json_extract(r.record_json, '$.requester.sessionId') = ? ORDER BY c.record_id LIMIT 100",
        this.homeKey,
        commandId,
        sessionId,
      )
      .toArray();
    for (const row of rows) {
      const { record_id: recordId } = decode(row);
      this.options.owner.transactionSync(() => {
        this.options.owner.sql.exec(
          "DELETE FROM approval_commands WHERE home_key = ? AND record_id = ? AND command_id = ?",
          this.homeKey,
          recordId,
          commandId,
        );
        const left = Schema.decodeUnknownSync(Schema.Struct({ n: Schema.Int }))(
          this.options.owner.sql
            .exec(
              "SELECT COUNT(*) AS n FROM approval_commands WHERE home_key = ? AND record_id = ?",
              this.homeKey,
              recordId,
            )
            .toArray()[0],
        ).n;
        if (left > 0) return;
        this.withdraw(recordId);
        // Sent work goes on and may be saved and charged: it is still told.
        if (this.get(recordId)?.state === "waiting") return;
        this.options.owner.sql.exec(
          "UPDATE approval_deliveries SET state = 'cancelled' WHERE home_key = ? AND record_id = ? AND state = 'owed'",
          this.homeKey,
          recordId,
        );
      });
    }
    return rows.length;
  }

  /** The Agent is gone: every unanswered request it made ends, silently. One bounded batch. */
  withdrawForAgent(agentId: string): number {
    this.deleteAgentRules(agentId);
    return this.withdrawMatching(
      "json_extract(record_json, '$.requester.agentId') = ?",
      agentId,
    );
  }

  private withdrawMatching(
    condition: string,
    ...params: readonly (string | number)[]
  ): number {
    const rows = this.options.owner.sql
      .exec(
        `SELECT record_id FROM approval_records WHERE home_key = ? AND (json_extract(record_json, '$.state') IN ('pending', 'approved') OR (json_extract(record_json, '$.state') = 'denied' AND json_extract(record_json, '$.refusalCode') = 'credit_required')) AND ${condition} ORDER BY record_id LIMIT 100`,
        this.homeKey,
        ...params,
      )
      .toArray();
    for (const row of rows) {
      const { record_id: recordId } = decodeRecordId(row);
      this.withdraw(recordId);
      this.options.owner.sql.exec(
        "UPDATE approval_deliveries SET state = 'cancelled' WHERE home_key = ? AND record_id = ? AND state = 'owed'",
        this.homeKey,
        recordId,
      );
    }
    return rows.length;
  }

  /**
   * The requester was told this request is waiting: the home now owes it
   * exactly one follow-up once the record ends. Asking again changes nothing.
   */
  deliveryAdmission(
    recordId: string,
    commandId: string | null,
  ): ApprovalAdmissionRefusal | null {
    const state = Schema.decodeUnknownSync(
      Schema.Struct({
        count: Schema.Int,
        unknown_cause: Schema.Int,
        replay: Schema.Int,
      }),
    )(
      this.options.owner.sql
        .exec(
          `SELECT COUNT(*) AS count,
       COALESCE((SELECT unknown_cause FROM approval_delivery_work WHERE home_key=? AND record_id=?),
         CASE WHEN EXISTS (SELECT 1 FROM approval_deliveries WHERE home_key=? AND record_id=?) THEN 1 ELSE 0 END) AS unknown_cause,
       EXISTS (SELECT 1 FROM approval_commands WHERE home_key=? AND record_id=? AND command_id=?) AS replay
       FROM approval_commands WHERE home_key=? AND record_id=?`,
          this.homeKey,
          recordId,
          this.homeKey,
          recordId,
          this.homeKey,
          recordId,
          commandId,
          this.homeKey,
          recordId,
        )
        .toArray()[0],
    );
    if (state.replay === 1 || (commandId === null && state.unknown_cause === 1))
      return null;
    return state.count + state.unknown_cause < 128
      ? null
      : {
          refusalDetail:
            "This approval already serves 128 requests. Wait for its result before asking again.",
        };
  }

  /** Atomically record the promised result and its complete set of asking work. */
  expectDelivery(recordId: string, commandId: string | null): void {
    this.options.owner.transactionSync(() => {
      this.recordAskingWork(recordId, commandId);
      this.options.owner.sql.exec(
        "INSERT OR IGNORE INTO approval_deliveries (home_key, record_id, state, attempts, next_at) VALUES (?, ?, 'owed', 0, 0)",
        this.homeKey,
        recordId,
      );
    });
  }

  private recordAskingWork(recordId: string, commandId: string | null): void {
    // A new tracked delivery knows all its asking references. An older delivery
    // without this fact remains unknown; an unidentified join cannot be undone.
    this.options.owner.sql.exec(
      `INSERT INTO approval_delivery_work (home_key,record_id,unknown_cause)
         VALUES (?,?,CASE WHEN ? IS NULL OR (
           EXISTS (SELECT 1 FROM approval_deliveries WHERE home_key=? AND record_id=?)
           AND NOT EXISTS (SELECT 1 FROM approval_delivery_work WHERE home_key=? AND record_id=?)
         ) THEN 1 ELSE 0 END)
         ON CONFLICT(home_key,record_id) DO UPDATE SET unknown_cause=MAX(unknown_cause,excluded.unknown_cause)`,
      this.homeKey,
      recordId,
      commandId,
      this.homeKey,
      recordId,
      this.homeKey,
      recordId,
    );
    if (commandId !== null)
      this.options.owner.sql.exec(
        "INSERT OR IGNORE INTO approval_commands (home_key, record_id, command_id) VALUES (?, ?, ?)",
        this.homeKey,
        recordId,
        commandId,
      );
  }

  /** Every asking work stays a cause of the one outcome notice, including joins. */
  deliveryCommandIds(recordId: string): readonly (string | null)[] {
    const decode = Schema.decodeUnknownSync(
      Schema.Struct({ command_id: Schema.String }),
    );
    const marker = this.options.owner.sql
      .exec(
        "SELECT unknown_cause FROM approval_delivery_work WHERE home_key=? AND record_id=?",
        this.homeKey,
        recordId,
      )
      .toArray()[0];
    const unknown =
      marker === undefined ||
      Schema.decodeUnknownSync(Schema.Struct({ unknown_cause: Schema.Int }))(
        marker,
      ).unknown_cause === 1;
    const ids = new Set<string | null>(unknown ? [null] : []);
    const rows = this.options.owner.sql
      .exec(
        "SELECT command_id FROM approval_commands WHERE home_key=? AND record_id=? ORDER BY command_id LIMIT 129",
        this.homeKey,
        recordId,
      )
      .toArray();
    for (const row of rows) ids.add(decode(row).command_id);
    if (ids.size > 128)
      throw new Error("An approval outcome has more than 128 asking works");
    return ids.size === 0 ? [null] : [...ids];
  }

  /**
   * A completion acknowledges the attempt it observed, not whatever a later
   * human press made current. Omission names the original, un-retried attempt.
   */
  private forAttempt(
    recordId: string,
    creditRetry: number,
    update: () => boolean,
  ): boolean {
    return this.options.owner.transactionSync(() => {
      const record = this.get(recordId);
      if (record === null || (record.creditRetry ?? 0) !== creditRetry)
        return false;
      return update();
    });
  }

  /** Keep this attempt's App words; an old callback cannot overwrite a retry. */
  recordDeliveryCause(recordId: string, cause: string, creditRetry = 0): void {
    this.forAttempt(
      recordId,
      creditRetry,
      () =>
        this.options.owner.sql
          .exec(
            "UPDATE approval_deliveries SET cause = ? WHERE home_key = ? AND record_id = ? RETURNING record_id",
            cause.slice(0, 1000),
            this.homeKey,
            recordId,
          )
          .toArray().length === 1,
    );
  }

  /** Ended records whose follow-up is owed and due, oldest first; bounded, no side effects. */
  dueDeliveries(limit: number): readonly Readonly<{
    record: ApprovalRecord;
    attempts: number;
    cause: string | null;
  }>[] {
    const decode = Schema.decodeUnknownSync(
      Schema.Struct({
        record_id: ApprovalRecordSchema.fields.recordId,
        attempts: Schema.Int,
        cause: Schema.NullOr(Schema.String),
      }),
    );
    return this.options.owner.sql
      .exec(
        "SELECT d.record_id AS record_id, d.attempts AS attempts, d.cause AS cause FROM approval_deliveries d JOIN approval_records r ON r.home_key = d.home_key AND r.record_id = d.record_id WHERE d.home_key = ? AND d.state = 'owed' AND d.next_at <= ? AND json_extract(r.record_json, '$.state') IN ('applied', 'denied', 'withdrawn', 'expired', 'outcome_unknown') ORDER BY d.record_id LIMIT ?",
        this.homeKey,
        this.options.now(),
        limit,
      )
      .toArray()
      .flatMap((raw) => {
        const row = decode(raw);
        const record = this.get(row.record_id);
        return record === null
          ? []
          : [{ record, attempts: row.attempts, cause: row.cause }];
      });
  }

  /** Earliest time a deferred follow-up is due again, or null when none waits. */
  nextDeliveryAt(): number | null {
    const row = this.options.owner.sql
      .exec(
        "SELECT MIN(d.next_at) AS due FROM approval_deliveries d JOIN approval_records r ON r.home_key = d.home_key AND r.record_id = d.record_id WHERE d.home_key = ? AND d.state = 'owed' AND json_extract(r.record_json, '$.state') IN ('applied', 'denied', 'withdrawn', 'expired', 'outcome_unknown')",
        this.homeKey,
      )
      .toArray()[0];
    return Schema.decodeUnknownSync(
      Schema.Struct({ due: Schema.NullOr(Schema.Int) }),
    )(row).due;
  }

  /** True only when this attempt's owed follow-up was finished. */
  finishDelivery(
    recordId: string,
    outcome: "delivered" | "undeliverable",
    creditRetry = 0,
  ): boolean {
    return this.forAttempt(
      recordId,
      creditRetry,
      () =>
        this.options.owner.sql
          .exec(
            "UPDATE approval_deliveries SET state = ? WHERE home_key = ? AND record_id = ? AND state = 'owed' RETURNING record_id",
            outcome,
            this.homeKey,
            recordId,
          )
          .toArray().length === 1,
    );
  }

  /**
   * The asking Session was told this request waits on a person: the home now
   * owes it a release once the record ends, however it ends.
   */
  expectHold(recordId: string): void {
    this.options.owner.sql.exec(
      "INSERT OR IGNORE INTO approval_holds (home_key, record_id, state, attempts, next_at) VALUES (?, ?, 'held', 0, 0)",
      this.homeKey,
      recordId,
    );
  }

  /** Ended records whose Session still holds them and whose release is due; bounded, no side effects. */
  dueReleases(
    limit: number,
  ): readonly Readonly<{ record: ApprovalRecord; attempts: number }>[] {
    const decode = Schema.decodeUnknownSync(
      Schema.Struct({
        record_id: ApprovalRecordSchema.fields.recordId,
        attempts: Schema.Int,
      }),
    );
    return this.options.owner.sql
      .exec(
        "SELECT h.record_id AS record_id, h.attempts AS attempts FROM approval_holds h JOIN approval_records r ON r.home_key = h.home_key AND r.record_id = h.record_id WHERE h.home_key = ? AND h.state = 'held' AND h.next_at <= ? AND json_extract(r.record_json, '$.state') IN ('applied', 'denied', 'withdrawn', 'expired', 'outcome_unknown') ORDER BY h.record_id LIMIT ?",
        this.homeKey,
        this.options.now(),
        limit,
      )
      .toArray()
      .flatMap((raw) => {
        const row = decode(raw);
        const record = this.get(row.record_id);
        return record === null ? [] : [{ record, attempts: row.attempts }];
      });
  }

  /** Earliest time a deferred release is due again, or null when none waits. */
  nextReleaseAt(): number | null {
    const row = this.options.owner.sql
      .exec(
        "SELECT MIN(h.next_at) AS due FROM approval_holds h JOIN approval_records r ON r.home_key = h.home_key AND r.record_id = h.record_id WHERE h.home_key = ? AND h.state = 'held' AND json_extract(r.record_json, '$.state') IN ('applied', 'denied', 'withdrawn', 'expired', 'outcome_unknown')",
        this.homeKey,
      )
      .toArray()[0];
    return Schema.decodeUnknownSync(
      Schema.Struct({ due: Schema.NullOr(Schema.Int) }),
    )(row).due;
  }

  /** Finish only the observed attempt's release; an older release cannot clear a new hold. */
  finishRelease(recordId: string, creditRetry = 0): boolean {
    return this.forAttempt(
      recordId,
      creditRetry,
      () =>
        this.options.owner.sql
          .exec(
            "UPDATE approval_holds SET state = 'released' WHERE home_key = ? AND record_id = ? AND state = 'held' RETURNING record_id",
            this.homeKey,
            recordId,
          )
          .toArray().length === 1,
    );
  }

  /** A release that did not land: defer only the attempt that was observed. */
  deferRelease(recordId: string, nextAt: number, creditRetry = 0): void {
    this.forAttempt(
      recordId,
      creditRetry,
      () =>
        this.options.owner.sql
          .exec(
            "UPDATE approval_holds SET attempts = attempts + 1, next_at = ? WHERE home_key = ? AND record_id = ? AND state = 'held' RETURNING record_id",
            nextAt,
            this.homeKey,
            recordId,
          )
          .toArray().length === 1,
    );
  }

  /** A failed delivery: defer only the attempt that was observed. */
  deferDelivery(recordId: string, nextAt: number, creditRetry = 0): void {
    this.forAttempt(
      recordId,
      creditRetry,
      () =>
        this.options.owner.sql
          .exec(
            "UPDATE approval_deliveries SET attempts = attempts + 1, next_at = ? WHERE home_key = ? AND record_id = ? AND state = 'owed' RETURNING record_id",
            nextAt,
            this.homeKey,
            recordId,
          )
          .toArray().length === 1,
    );
  }

  /** Expire one bounded home-local quantum without a member read or an approval. */
  expirePending(): void {
    const decode = Schema.decodeUnknownSync(
      Schema.Struct({
        record_id: ApprovalRecordSchema.fields.recordId,
      }),
    );
    const rows = this.options.owner.sql
      .exec(
        "SELECT record_id FROM approval_records WHERE home_key = ? AND json_extract(record_json, '$.state') = 'pending' AND json_extract(record_json, '$.expiresAt') <= ? ORDER BY record_id LIMIT 100",
        this.homeKey,
        this.options.now(),
      )
      .toArray();
    for (const row of rows) this.get(decode(row).record_id);
  }

  /** Earliest native wake for waiting or unfinished effects; no claim or dispatch. */
  nextWakeAt(): number | null {
    const row = this.options.owner.sql
      .exec(
        "SELECT MIN(CASE WHEN json_extract(record_json, '$.state') = 'pending' THEN json_extract(record_json, '$.expiresAt') ELSE ? END) AS wake_at FROM approval_records WHERE home_key = ? AND json_extract(record_json, '$.state') IN ('pending', 'approved', 'claimed')",
        this.options.now() + 250,
        this.homeKey,
      )
      .toArray()[0];
    const decodeWake = Schema.decodeUnknownSync(
      Schema.Struct({
        wake_at: Schema.NullOr(ApprovalRecordSchema.fields.expiresAt),
      }),
    );
    const waits = this.options.owner.sql
      .exec(
        "SELECT MIN(MIN(w.next_at, w.deadline)) AS wake_at FROM approval_waits w JOIN approval_records r ON r.home_key = w.home_key AND r.record_id = w.record_id WHERE w.home_key = ? AND json_extract(r.record_json, '$.state') = 'waiting'",
        this.homeKey,
      )
      .toArray()[0];
    const due = [decodeWake(row).wake_at, decodeWake(waits).wake_at].filter(
      (at) => at !== null,
    );
    return due.length === 0 ? null : Math.min(...due);
  }

  /** Bounded approved work for the native owner; selection never claims or dispatches. */
  pendingApplications(): readonly string[] {
    const decode = Schema.decodeUnknownSync(
      Schema.Struct({ record_id: ApprovalRecordSchema.fields.recordId }),
    );
    return this.options.owner.sql
      .exec(
        "SELECT record_id FROM approval_records WHERE home_key = ? AND json_extract(record_json, '$.state') = 'approved' ORDER BY record_id LIMIT 100",
        this.homeKey,
      )
      .toArray()
      .map((row) => decode(row).record_id);
  }

  /** Waiting records due to be asked again, soonest first; no side effects. */
  dueWaits(limit: number): readonly string[] {
    return this.options.owner.sql
      .exec(
        "SELECT w.record_id AS record_id FROM approval_waits w JOIN approval_records r ON r.home_key = w.home_key AND r.record_id = w.record_id WHERE w.home_key = ? AND MIN(w.next_at, w.deadline) <= ? AND json_extract(r.record_json, '$.state') = 'waiting' ORDER BY MIN(w.next_at, w.deadline), w.record_id LIMIT ?",
        this.homeKey,
        this.options.now(),
        limit,
      )
      .toArray()
      .map((row) => decodeRecordId(row).record_id);
  }

  /**
   * Ask a waiting operation again. It stays `waiting` while asked: the ask
   * carries the same record identity, so a restart mid-ask simply asks once
   * more. Past the deadline it ends unfinished without another ask.
   */
  async resume(
    recordId: string,
    host: ApprovalApplyHost,
  ): Promise<ApprovalApplyResult> {
    const record = this.get(recordId);
    if (record?.state !== "waiting") return this.run(recordId, host);
    const wait = decodeWait(
      this.options.owner.sql
        .exec(
          "SELECT next_at, deadline, detail, working FROM approval_waits WHERE home_key = ? AND record_id = ?",
          this.homeKey,
          recordId,
        )
        .toArray()[0],
    );
    const now = this.options.now();
    // Past the bound it is asked one last time: the work may be done and only
    // its reply, or its charge, lost.
    const last = now >= wait.deadline;
    if (!last && now < wait.next_at) return { kind: "waiting", record };
    const gaveUp = (detail: string | null | undefined) =>
      this.finishDenied(record, {
        kind: "refused",
        reason: "unfinished",
        refusalDetail:
          `It was still not finished after ${String(APPROVAL_WAIT_MS / 60_000)} minutes. ${detail ?? ""}`
            .trim()
            .slice(0, 512),
      });
    const input = decodeJson(this.payload(recordId).input_json);
    try {
      const admission = await host.recheck(record, input);
      if (admission.kind === "refused")
        return this.finishDenied(record, unfinished(admission));
      if (admission.authorityFence !== record.authorityFence)
        return this.finishDenied(
          record,
          unfinished({ kind: "refused", reason: "fenced" }),
        );
      const completion = await this.send(host, record, input);
      if (completion.kind === "over_limit")
        return this.askAfterAll(
          record,
          completion.priceMilliunits,
          completion.spentMilliunits,
        );
      if (completion.kind === "pending") {
        // Refusals only until now, and this last ask started the work: its
        // wait begins here.
        const started = wait.working === 0 && completion.working === true;
        return last && !started
          ? gaveUp(completion.detail ?? wait.detail)
          : this.park(record, completion);
      }
      if (completion.kind === "refused")
        return this.finishDenied(record, unfinished(completion));
      return this.finishApplied(record, completion.output);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : undefined;
      // The same identity is safe to send again; only the deadline ends it.
      return last
        ? gaveUp(detail ?? wait.detail)
        : this.park(record, {
            kind: "pending",
            retryAfterMs: RECHECK_MS,
            ...(detail !== undefined && { detail }),
          });
    }
  }

  /**
   * The one place a recorded operation is sent. Whatever the first send
   * carries for this record, every later ask carries too.
   */
  private send(
    host: ApprovalApplyHost,
    record: ApprovalRecord,
    input: typeof Schema.Json.Type,
  ): Promise<ApprovalDispatchCompletion> {
    const current = this.get(record.recordId);
    if (current?.state !== record.state || current.revision !== record.revision)
      return Promise.resolve({
        kind: "refused",
        reason: "not-executed",
        refusalDetail: "This attempt is no longer current.",
      });
    const limit = this.limit(record.recordId);
    const call = { record, input };
    return host.dispatch(
      limit === undefined ? call : { ...call, limitMilliunits: limit },
    );
  }

  /**
   * Keep a sent, unfinished operation: the one transition into `waiting` and
   * each later ask. It owes the asking Session exactly one follow-up and holds
   * it until then, also when a policy sent it without a card.
   */
  private park(
    record: ApprovalRecord,
    completion: Extract<ApprovalDispatchCompletion, { kind: "pending" }>,
  ): ApprovalApplyResult {
    return this.options.owner.transactionSync(() => {
      const current = this.get(record.recordId);
      if (
        current?.state !== record.state ||
        current.revision !== record.revision
      )
        return { kind: "refused", reason: "outcome-unknown" };
      const now = this.options.now();
      this.options.owner.sql.exec(
        "INSERT INTO approval_waits (home_key, record_id, next_at, deadline, detail, working) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (home_key, record_id) DO UPDATE SET next_at = excluded.next_at, deadline = CASE WHEN working = 0 AND excluded.working = 1 THEN excluded.deadline ELSE deadline END, detail = COALESCE(excluded.detail, detail), working = MAX(working, excluded.working)",
        this.homeKey,
        record.recordId,
        now + askAfter(completion.retryAfterMs),
        now + APPROVAL_WAIT_MS,
        completion.detail?.slice(0, 512) ?? null,
        completion.working === true ? 1 : 0,
      );
      if (current.state === "waiting")
        return { kind: "waiting", record: current };
      const waiting: ApprovalRecord = {
        ...current,
        state: "waiting",
        updatedAt: now,
        revision: current.revision + 1,
      };
      this.save(waiting);
      // A Stop while it was first being sent cancelled the update; work that
      // goes on is still told.
      this.options.owner.sql.exec(
        "INSERT INTO approval_deliveries (home_key, record_id, state, attempts, next_at) VALUES (?, ?, 'owed', 0, 0) ON CONFLICT (home_key, record_id) DO UPDATE SET state = 'owed' WHERE state = 'cancelled'",
        this.homeKey,
        record.recordId,
      );
      this.expectHold(record.recordId);
      return { kind: "waiting", record: waiting };
    });
  }

  private finishApplied(
    record: ApprovalRecord,
    output: typeof Schema.Json.Type,
  ): ApprovalApplyResult {
    const outputJson = encodeJson(output);
    return this.options.owner.transactionSync(() => {
      const current = this.get(record.recordId);
      if (
        current?.state !== record.state ||
        current.revision !== record.revision
      )
        return { kind: "refused", reason: "outcome-unknown" };
      this.options.owner.sql.exec(
        "UPDATE approval_payloads SET output_json = ? WHERE home_key = ? AND record_id = ?",
        outputJson,
        this.homeKey,
        record.recordId,
      );
      this.forgetWait(record.recordId);
      const applied: ApprovalRecord = {
        ...current,
        state: "applied",
        updatedAt: this.options.now(),
        revision: current.revision + 1,
      };
      this.save(applied);
      return { kind: "applied", record: applied, output };
    });
  }

  /**
   * Team boot: a policy approval applies inside the call that asked, and that
   * call died with its isolate, so the unclaimed record must never run alone.
   * One bounded batch; a caller repeats until it returns 0.
   */
  withdrawPolicyApproved(keepModule = ""): number {
    const rows = this.options.owner.sql
      .exec(
        "SELECT record_id FROM approval_records WHERE home_key = ? AND json_extract(record_json, '$.state') = 'approved' AND json_extract(record_json, '$.by.kind') = 'policy' AND json_extract(record_json, '$.module') <> ? ORDER BY record_id LIMIT 100",
        this.homeKey,
        keepModule,
      )
      .toArray();
    for (const row of rows)
      this.withdraw(decodeRecordId(row).record_id, "restarted");
    return rows.length;
  }

  /** The recorded output of an applied record, for the follow-up that reports it. */
  readOutput(recordId: string): typeof Schema.Json.Type | null {
    const output =
      this.get(recordId) === null ? null : this.payload(recordId).output_json;
    return output === null ? null : decodeJson(output);
  }

  /** Typed host access to the persisted input; member views carry its exact JSON bytes separately. */
  readInput(recordId: string): typeof Schema.Json.Type | null {
    if (this.get(recordId) === null) return null;
    return decodeJson(this.payload(recordId).input_json);
  }

  /**
   * Claim and apply one approved record exactly once. A waiting call applies
   * its own record; the native owner's work loop applies the rest.
   */
  apply(
    recordId: string,
    host: ApprovalApplyHost,
  ): Promise<ApprovalApplyResult> {
    return this.run(recordId, host);
  }

  private async run(
    recordId: string,
    host: ApprovalApplyHost,
  ): Promise<ApprovalApplyResult> {
    const claim = this.options.owner.transactionSync(() => {
      const record = this.get(recordId);
      if (record === null)
        return {
          kind: "refused",
          reason: "not-found",
        } satisfies ApprovalRefusal;
      if (record.state === "applied") {
        const output = this.payload(recordId).output_json;
        if (output === null)
          throw new Error("Applied approval has no recorded output");
        return {
          kind: "applied",
          record,
          output: decodeJson(output),
        } satisfies ApprovalApplyResult;
      }
      if (record.state === "expired")
        return { kind: "refused", reason: "expired" } satisfies ApprovalRefusal;
      if (record.state === "denied" || record.state === "withdrawn")
        return this.refusedResult(record);
      if (record.state === "claimed")
        return {
          kind: "refused",
          reason: "in-flight",
        } satisfies ApprovalRefusal;
      if (record.state === "outcome_unknown")
        return {
          kind: "refused",
          reason: "outcome-unknown",
        } satisfies ApprovalRefusal;
      if (record.state === "waiting")
        return { kind: "waiting", record } satisfies ApprovalApplyResult;
      if (record.state !== "approved")
        return { kind: "refused", reason: "pending" } satisfies ApprovalRefusal;
      const input = decodeJson(this.payload(recordId).input_json);
      const claimed: ApprovalRecord = {
        ...record,
        state: "claimed",
        updatedAt: this.options.now(),
        revision: record.revision + 1,
      };
      this.save(claimed);
      return { kind: "claimed", record: claimed, input } satisfies Readonly<{
        kind: "claimed";
        record: ApprovalRecord;
        input: typeof Schema.Json.Type;
      }>;
    });
    if (claim.kind !== "claimed") return claim;
    try {
      const admission = await host.recheck(claim.record, claim.input);
      if (admission.kind === "refused")
        return this.finishDenied(claim.record, admission);
      if (admission.authorityFence !== claim.record.authorityFence)
        return this.finishDenied(claim.record, {
          kind: "refused",
          reason: "fenced",
        });
      const completion = await this.send(host, claim.record, claim.input);
      if (completion.kind === "over_limit")
        return this.askAfterAll(
          claim.record,
          completion.priceMilliunits,
          completion.spentMilliunits,
        );
      if (completion.kind === "pending")
        return this.park(claim.record, completion);
      if (completion.kind === "refused")
        return this.finishDenied(claim.record, completion);
      return this.finishApplied(claim.record, completion.output);
    } catch {
      // A failed authority read or dispatch cannot authorize a retry of a durable claim.
      return this.options.owner.transactionSync(() => {
        const current = this.get(recordId);
        if (
          current?.state === "claimed" &&
          current.revision === claim.record.revision
        ) {
          this.save({
            ...current,
            state: "outcome_unknown",
            reason: "outcome-unknown",
            updatedAt: this.options.now(),
            revision: current.revision + 1,
          });
        }
        return { kind: "refused", reason: "outcome-unknown" };
      });
    }
  }

  private forgetWait(recordId: string): void {
    this.options.owner.sql.exec(
      "DELETE FROM approval_waits WHERE home_key = ? AND record_id = ?",
      this.homeKey,
      recordId,
    );
  }

  private finishDenied(
    record: ApprovalRecord,
    refusal:
      ApprovalHostRefusal | Readonly<{ kind: "refused"; reason: "fenced" }>,
  ): ApprovalRefusal {
    return this.options.owner.transactionSync(() => {
      const current = this.get(record.recordId);
      if (
        current === null ||
        (current.state !== "claimed" &&
          current.state !== "approved" &&
          current.state !== "waiting") ||
        current.state !== record.state ||
        current.revision !== record.revision
      )
        return { kind: "refused", reason: "outcome-unknown" };
      const { reason } = refusal;
      const detail =
        "refusalDetail" in refusal
          ? {
              refusalDetail: refusal.refusalDetail,
              ...("refusalCode" in refusal && {
                refusalCode: refusal.refusalCode,
              }),
            }
          : {};
      this.forgetWait(record.recordId);
      this.save({
        ...current,
        state: "denied",
        reason,
        ...detail,
        updatedAt: this.options.now(),
        revision: current.revision + 1,
      });
      return { kind: "refused", reason, ...detail };
    });
  }

  /** Native host boot only: orphaned durable claims must never be redispatched. */
  recoverClaims(): readonly ApprovalRecord[] {
    return this.options.owner.transactionSync(() => {
      const records = this.options.owner.sql
        .exec(
          "SELECT record_json FROM approval_records WHERE home_key = ? AND json_extract(record_json, '$.state') = 'claimed' ORDER BY record_id LIMIT 100",
          this.homeKey,
        )
        .toArray();
      return records.map((raw) => {
        const record = decodeRecord(decodeRow(raw).record_json);
        const unknown: ApprovalRecord = {
          ...record,
          state: "outcome_unknown",
          reason: "outcome-unknown",
          updatedAt: this.options.now(),
          revision: record.revision + 1,
        };
        this.save(unknown);
        return unknown;
      });
    });
  }

  private refusedResult(record: ApprovalRecord): ApprovalRefusal {
    let refusal: ApprovalRefusal = {
      kind: "refused",
      reason: record.reason ?? "declined",
    };
    if (record.refusalDetail !== undefined)
      refusal = { ...refusal, refusalDetail: record.refusalDetail };
    if (record.refusalCode !== undefined)
      refusal = { ...refusal, refusalCode: record.refusalCode };
    return record.reason !== "declined" || record.denialNote === undefined
      ? refusal
      : { ...refusal, denialNote: record.denialNote };
  }

  private payload(recordId: string) {
    const raw = this.options.owner.sql
      .exec(
        "SELECT input_json, output_json FROM approval_payloads WHERE home_key = ? AND record_id = ?",
        this.homeKey,
        recordId,
      )
      .toArray()[0];
    if (raw === undefined)
      throw new Error("Approval has no persisted operation payload");
    return decodePayload(raw);
  }

  /** Every change raises the revision: an older page's answer names only that. */
  private save(record: ApprovalRecord): void {
    const stored = this.options.owner.sql
      .exec(
        "SELECT record_json FROM approval_records WHERE home_key = ? AND record_id = ?",
        this.homeKey,
        record.recordId,
      )
      .toArray()[0];
    if (
      stored === undefined ||
      record.revision <= decodeRecord(decodeRow(stored).record_json).revision
    )
      throw new Error("A stored approval may change only with a new revision");
    this.options.owner.sql.exec(
      "UPDATE approval_records SET record_json = ? WHERE home_key = ? AND record_id = ?",
      encodeRecord(record),
      this.homeKey,
      record.recordId,
    );
  }

  /** A waiting shared write must disclose an outside or unknown co-requester. */
  noteSource(
    recordId: string,
    source: ApprovalRecord["description"]["source"],
  ): void {
    if (source === undefined || source.kind === "session") return;
    this.options.owner.transactionSync(() => {
      const record = this.get(recordId);
      if (record?.state !== "pending") return;
      // A member's replay cannot erase a known outside requester. Keep its attestation.
      if (record.description.source?.kind === "channel") return;
      if (JSON.stringify(record.description.source) === JSON.stringify(source))
        return;
      this.save({
        ...record,
        description: { ...record.description, source },
        revision: record.revision + 1,
        updatedAt: this.options.now(),
      });
    });
  }

  /** Read a record from this home only; the maintained decoder owns stored JSON. */
  get(recordId: string): ApprovalRecord | null {
    return this.options.owner.transactionSync(() => {
      const raw = this.options.owner.sql
        .exec(
          "SELECT record_json FROM approval_records WHERE home_key = ? AND record_id = ?",
          this.homeKey,
          recordId,
        )
        .toArray()[0];
      if (raw === undefined) return null;
      const record = decodeRecord(decodeRow(raw).record_json);
      const now = this.options.now();
      if (record.state !== "pending" || now < record.expiresAt) return record;
      const expired: ApprovalRecord = {
        ...record,
        state: "expired",
        reason: "expired",
        updatedAt: now,
        revision: record.revision + 1,
      };
      this.save(expired);
      return expired;
    });
  }
}

/**
 * The rows of one listed state. A request past its deadline still says pending
 * until it is read, and is listed as expired. The state stands alone in each
 * comparison so `approval_records_by_state` finds the rows: a list of what is
 * waiting never reads the answered ones, which are kept for good.
 */
function listedState(state: ApprovalListInput["state"], now: number) {
  const is = "json_extract(record_json, '$.state') =";
  const deadline = "json_extract(record_json, '$.expiresAt')";
  if (state === undefined) return { sql: "", values: [] };
  if (state === "pending")
    return { sql: ` AND ${is} 'pending' AND ${deadline} > ?`, values: [now] };
  if (state === "expired")
    return {
      sql: ` AND (${is} 'expired' OR (${is} 'pending' AND ${deadline} <= ?))`,
      values: [now],
    };
  return { sql: ` AND ${is} ?`, values: [state] };
}
