import * as Schema from "effect/Schema";

const Identity = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(256),
);
const Revision = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
);
const Timestamp = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
);

/** The effect class is independent of reversibility; ON includes both. */
export const ApprovalAccessSchema = Schema.Literals(["write", "external"]);
/** One operation module, or every module when module is null. */
export const ApprovalFamilySchema = Schema.Struct({
  module: Schema.NullOr(Identity),
  access: ApprovalAccessSchema,
});
/** One requesting Agent, or the entire home when agentId is null. */
export const ApprovalScopeSchema = Schema.Struct({
  agentId: Schema.NullOr(Identity),
});
/** Stable requester identity supplied by the host, never by tool arguments. */
export const ApprovalRequesterSchema = Schema.Struct({
  principalId: Identity,
  agentId: Schema.NullOr(Identity),
  sessionId: Schema.NullOr(Identity),
  displayName: Identity,
});
/** Origin attested by the host, separate from App input and display labels. */
export const ApprovalProvenanceSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("session") }),
  Schema.Struct({
    kind: Schema.Literal("channel"),
    provider: Identity,
    via: Schema.optionalKey(
      Schema.Array(Identity).check(Schema.isMaxLength(8)),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("unknown"),
    via: Schema.optionalKey(
      Schema.Array(Identity).check(Schema.isMaxLength(8)),
    ),
  }),
]);
/** Missing attestation is unknown; renderers must never infer it from input. */
export type ApprovalProvenance = typeof ApprovalProvenanceSchema.Type;

/** Host-built display fields accompany the digest of the complete proposed input. */
export const ApprovalDescriptionSchema = Schema.Struct({
  /** Optional because not every approval home has Session/channel context. */
  source: Schema.optionalKey(ApprovalProvenanceSchema),
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  /** Host- or catalog-authored display copy, not identity or authorization. */
  subject: Schema.optionalKey(
    Schema.Struct({
      /**
       * Who wrote the copy: an "app" (a name and label an App's own manifest
       * chose) or the "host" (Fungi built it, and it may name a private Site or
       * repository). A public card prints the subject only for "app".
       */
      origin: Schema.Literals(["app", "host"]),
      displayName: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(80),
      ),
      operationLabel: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(1000),
      ),
    }),
  ),
  fields: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        label: Schema.String.check(Schema.isMaxLength(40)),
        value: Schema.String.check(Schema.isMaxLength(160)),
      }),
    ).check(Schema.isMaxLength(16)),
  ),
  omittedFields: Schema.optionalKey(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  ),
  summary: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  ),
  inputBytes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  inputSha256: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
});
/** Immediate normal tool result: no effect ran and no Agent turn is suspended. */
export const PendingApprovalSchema = Schema.Struct({
  kind: Schema.Literal("pending_approval"),
  recordId: Identity,
  description: ApprovalDescriptionSchema,
});
/** Deferred apply is delivered later through the existing Agent new-message path. */
export type PendingApproval = typeof PendingApprovalSchema.Type;
/** All renderers use these same durable lifecycle states. */
export const ApprovalStateSchema = Schema.Literals([
  "requested",
  "pending",
  "approved",
  "claimed",
  /** Approved and sent; the operation answered that it is still working. */
  "waiting",
  "applied",
  "denied",
  "withdrawn",
  "expired",
  "outcome_unknown",
]);
/** Why a decision or apply was refused; unknown dispatch is never a denial. */
export const ApprovalRefusalReasonSchema = Schema.Literals([
  "not-found",
  "not-eligible",
  "already-answered",
  "stale-revision",
  "expired",
  "declined",
  "fenced",
  "not-granted",
  "read-only",
  "not-executed",
  /** It was sent and did not finish; nothing about it may claim success. */
  "unfinished",
  "pending",
  "in-flight",
  "outcome-unknown",
  "identity-conflict",
]);
/** The decision that stands when another answer got there first. */
export const ApprovalStandingSchema = Schema.Literals([
  "approved",
  "denied",
  "withdrawn",
]);
/** Human explanation for a denied approval; distinct from the typed refusal cause. */
export const MAX_APPROVAL_DENIAL_NOTE_LENGTH = 512;
/** Host-authored explanation of a refusal, distinct from a person's denial note. */
export const ApprovalRefusalDetailSchema = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
/** The host's own typed cause for a refusal, when its detail alone is not enough. */
export const ApprovalRefusalCodeSchema = Schema.Literals([
  "too_large",
  "channel_approval_limit",
  /** The host's own Prints was refused at Billing before its one provider call. */
  "credit_required",
]);
/** Bounded nonempty human feedback; user text, never approval authority. */
export const ApprovalDenialNoteSchema = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(MAX_APPROVAL_DENIAL_NOTE_LENGTH),
  Schema.isPattern(/^(?=.*\S)[^\p{Cc}\u2028\u2029]*$/u),
);
/** Defensive display limits, not authority to fetch or interpret image content. */
export const MAX_APPROVAL_EVIDENCE = 4;
/** Maximum attested PNG byte length in one evidence descriptor. */
export const MAX_APPROVAL_EVIDENCE_BYTES = 5 * 1024 * 1024;
/** Capability-attested content address; image bytes remain untrusted display-only data. */
export const ApprovalEvidenceSchema = Schema.Array(
  Schema.Struct({
    kind: Schema.Literal("artifact"),
    ref: Schema.String.check(Schema.isPattern(/^sha256:[a-f0-9]{64}$/)),
    mediaType: Schema.Literal("image/png"),
    bytes: Schema.Int.check(
      Schema.isGreaterThanOrEqualTo(1),
      Schema.isLessThanOrEqualTo(MAX_APPROVAL_EVIDENCE_BYTES),
    ),
  }),
).check(Schema.isMaxLength(MAX_APPROVAL_EVIDENCE));
/** Metadata only: never raw image bytes, prose, URLs or executable content. */
export type ApprovalEvidence = typeof ApprovalEvidenceSchema.Type;

/** Public record. The member view discloses input; output and executable continuations stay host-private. */
export const ApprovalRecordSchema = Schema.Struct({
  recordId: Identity,
  requester: ApprovalRequesterSchema,
  module: Identity,
  operation: Identity,
  access: ApprovalAccessSchema,
  description: ApprovalDescriptionSchema,
  evidence: Schema.optionalKey(ApprovalEvidenceSchema),
  authorityFence: Identity,
  reversibility: Schema.Literals(["reversible", "irreversible-external"]),
  state: ApprovalStateSchema,
  by: Schema.NullOr(
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal("human"), memberId: Identity }),
      Schema.Struct({ kind: Schema.Literal("policy") }),
    ]),
  ),
  reason: Schema.NullOr(ApprovalRefusalReasonSchema),
  /** A waiting call ended without an effect; never a person's denial or a timeout. */
  withdrawalCause: Schema.optionalKey(
    Schema.Literals(["restarted", "call-ended"]),
  ),
  refusalDetail: Schema.optionalKey(ApprovalRefusalDetailSchema),
  refusalCode: Schema.optionalKey(ApprovalRefusalCodeSchema),
  /** Explicit human retries only; stable across claims and result polling. */
  creditRetry: Schema.optionalKey(Revision),
  denialNote: Schema.optionalKey(ApprovalDenialNoteSchema),
  requestedAt: Timestamp,
  expiresAt: Timestamp,
  updatedAt: Timestamp,
  revision: Revision,
});
/** Digest of everything a card shows for one request; never authority by itself. */
export const ApprovalFingerprintSchema = Schema.String.check(
  Schema.isPattern(/^[a-f0-9]{64}$/),
);
/** Rights are recomputed for the holder on each read, not persisted on the record. */
export const ApprovalViewSchema = Schema.Struct({
  record: ApprovalRecordSchema,
  /** The call's enforced spending ceiling, only on an answerable card. */
  priceMilliunits: Schema.optionalKey(
    Schema.Int.check(
      Schema.isGreaterThanOrEqualTo(0),
      Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
    ),
  ),
  /**
   * What an approval of exactly this view must carry; null when the holder
   * cannot answer, absent when the reader did not say it reads fingerprints.
   */
  fingerprint: Schema.optionalKey(Schema.NullOr(ApprovalFingerprintSchema)),
  /** Exact hash-bound input bytes for a member with operation authority; otherwise withheld. */
  inputJson: Schema.NullOr(Schema.String),
  canAnswer: Schema.Boolean,
  canSetAutoApprove: Schema.Boolean,
  /**
   * What someone outside the Team wrote, which this request answers. Plain
   * text for a person to read; no part of what an approval runs.
   */
  outside: Schema.optionalKey(
    Schema.Struct({
      /** Where it was written, as the owner knows the place. */
      place: Schema.String,
      /** The writer's display name, shortened. */
      author: Schema.String,
      /** Their own words; null when they could not be loaded. */
      words: Schema.NullOr(Schema.String),
      /** Opens the message where it was written. */
      link: Schema.String,
    }),
  ),
});
/**
 * Whether the reader answers with the fingerprint of what it showed. A page
 * from before fingerprints does not say so, and refuses a view that has one.
 */
const ReadsFingerprintSchema = Schema.optionalKey(Schema.Literal(true));
/** Bounded reads with an opaque storage cursor. */
export const ApprovalListInputSchema = Schema.Struct({
  readsFingerprint: ReadsFingerprintSchema,
  /** Opt in: older strict card readers must not receive a new display field. */
  readsPrice: Schema.optionalKey(Schema.Literal(true)),
  state: Schema.optionalKey(ApprovalStateSchema),
  /** Restrict requester records, never the authenticated answering member. */
  requesterSession: Schema.optionalKey(
    Schema.Struct({ agentId: Identity, sessionId: Identity }),
  ),
  /** A typed host refusal, not display-text matching. */
  refusalCode: Schema.optionalKey(ApprovalRefusalCodeSchema),
  cursor: Schema.optionalKey(Identity),
  limit: Schema.optionalKey(
    Schema.Int.check(
      Schema.isGreaterThanOrEqualTo(1),
      Schema.isLessThanOrEqualTo(100),
    ),
  ),
});
/** Locate one public view without carrying actor identity in request data. */
export const ApprovalGetInputSchema = Schema.Struct({
  recordId: Identity,
  readsFingerprint: ReadsFingerprintSchema,
  readsPrice: Schema.optionalKey(Schema.Literal(true)),
});
/** An answer is a decision, never a confirm-labelled write itself. */
export const ApprovalAnswerInputSchema = Schema.Struct({
  recordId: Identity,
  decision: Schema.Literals(["approve", "deny"]),
  expectedRevision: Revision,
  /**
   * The fingerprint of the view the person saw. The ledger refuses an approval
   * without the current one as out of date. A page from before this field sends
   * none; `approvalsForPage` answers for it by the revision it showed.
   */
  fingerprint: Schema.optionalKey(Schema.NullOr(ApprovalFingerprintSchema)),
  denialNote: Schema.optionalKey(ApprovalDenialNoteSchema),
});
/** Explicit policy mutation. A false rule narrows a broader true rule. */
export const AutoApproveInputSchema = Schema.Struct({
  scope: ApprovalScopeSchema,
  family: ApprovalFamilySchema,
  enabled: Schema.Boolean,
});

/**
 * Whether the reader knows the App's name and the right to take a rule back in
 * a Full access exception. An older page refuses a state that has them.
 */
const ReadsRuleDetailsSchema = Schema.optionalKey(Schema.Literal(true));
/** Which Agent's Full access to read. */
export const FullAccessGetInputSchema = Schema.Struct({
  agentId: Identity,
  readsRuleDetails: ReadsRuleDetailsSchema,
});
/** One Agent's Full access: approve its App writes and outside actions without asking. */
export const FullAccessStateSchema = Schema.Struct({
  agentId: Identity,
  /** The two Agent-wide rules only; per-App exceptions never change it. */
  enabled: Schema.Boolean,
  /** Per-App rules that still decide for that App: this Agent's own, and home-wide ones. */
  exceptions: Schema.Array(
    Schema.Struct({
      module: Identity,
      /** The App's name as its last request showed it. */
      name: Schema.optionalKey(Schema.String),
      access: ApprovalAccessSchema,
      enabled: Schema.Boolean,
      /** This Agent's own rule, or one for every Agent in the home. */
      scope: Schema.Literals(["agent", "home"]),
      /** The current holder may take this rule back; absent when they may not. */
      canAskFirst: Schema.optionalKey(Schema.Boolean),
    }),
  ),
  /** The current holder may change it; a disabled switch is not an authorization check. */
  canSet: Schema.Boolean,
});
/** An explicit member choice for one Agent. An Agent can never send it. */
export const FullAccessSetInputSchema = Schema.Struct({
  agentId: Identity,
  readsRuleDetails: ReadsRuleDetailsSchema,
  enabled: Schema.Boolean,
});

/** Durable approval visible to every renderer. */
export type ApprovalRecord = typeof ApprovalRecordSchema.Type;
/** A single provider call that Billing refused, so only a person may start another try. */
export const approvalNeedsCredit = (
  record: Pick<ApprovalRecord, "state" | "refusalCode">,
): boolean =>
  record.state === "denied" && record.refusalCode === "credit_required";
/** The existing App invocation/result identity, advanced only by an explicit retry. */
export const approvalAttemptKey = (
  record: Pick<ApprovalRecord, "recordId" | "creditRetry">,
): string =>
  "approval:" +
  record.recordId +
  (record.creditRetry === undefined
    ? ""
    : ":try:" + String(record.creditRetry));

/** Current holder's projection. A disabled button is not an authorization check. */
export type ApprovalView = typeof ApprovalViewSchema.Type;
/** Bounded listing request. */
export type ApprovalListInput = typeof ApprovalListInputSchema.Type;
/** Revision-pinned answer. No actor identity is accepted on the wire. */
export type ApprovalAnswerInput = typeof ApprovalAnswerInputSchema.Type;
/** One per-home or per-Agent module/access rule. */
export type AutoApproveInput = typeof AutoApproveInputSchema.Type;
/** One per-App rule of an Agent that Full access does not override. */
export type FullAccessException = FullAccessState["exceptions"][number];
/** One Agent's Full access as the current holder sees it. */
export type FullAccessState = typeof FullAccessStateSchema.Type;
/** One typed refusal shared by answer/apply/policy entrypoints. */
export type ApprovalRefusal = Readonly<{
  kind: "refused";
  reason: typeof ApprovalRefusalReasonSchema.Type;
  denialNote?: typeof ApprovalDenialNoteSchema.Type;
  refusalDetail?: typeof ApprovalRefusalDetailSchema.Type;
  refusalCode?: typeof ApprovalRefusalCodeSchema.Type;
  /** With `already-answered` from `answer`: what was decided. */
  stands?: typeof ApprovalStandingSchema.Type;
}>;
/** The member-bound capability. Host authentication supplies the actor. */
export type Approvals = Readonly<{
  /** List a bounded page of this home's records for the current member. */
  list(
    input: ApprovalListInput,
  ): Promise<
    Readonly<{ items: readonly ApprovalView[]; nextCursor: string | null }>
  >;
  /** Read a member-scoped record view, or null when inaccessible. */
  get(input: typeof ApprovalGetInputSchema.Type): Promise<ApprovalView | null>;
  /** Record one current-member decision against the supplied record revision. */
  answer(
    input: ApprovalAnswerInput,
  ): Promise<
    Readonly<{ kind: "answered"; view: ApprovalView }> | ApprovalRefusal
  >;
  /** Update family policy without granting operation authority. */
  setAutoApprove(
    input: AutoApproveInput,
  ): Promise<
    Readonly<{ kind: "updated"; rule: AutoApproveInput }> | ApprovalRefusal
  >;
  /** Whether this Agent runs with Full access, and whether the holder may change it. */
  getFullAccess(
    input: typeof FullAccessGetInputSchema.Type,
  ): Promise<FullAccessState>;
  /**
   * Turn Full access on or off for one Agent. It approves the Agent's App
   * writes and outside actions without asking; requests the host marks
   * human-only (publishing, builds, spend, Team access) still ask. Turning it
   * on drops the Agent's per-App rules; turning it off drops its per-App "yes" rules.
   */
  setFullAccess(
    input: typeof FullAccessSetInputSchema.Type,
  ): Promise<
    Readonly<{ kind: "updated"; state: FullAccessState }> | ApprovalRefusal
  >;
}>;
