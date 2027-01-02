import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fromNodeSqlite } from "@fungi.computer/watchdog/node-sqlite";
import { expect, it, onTestFinished, vi } from "vitest";
import {
  ApprovalLedger,
  approvalAttemptKey,
  type ApprovalAdmissionRefusal,
  type ApprovalAnswerer,
  type ApprovalDispatchCompletion,
  type ApprovalRecord,
  type ApprovalRequest,
  type ApprovalSubmitHost,
} from "../src/index.js";
import { answerShown } from "./answer-shown.js";

const human = {
  kind: "human",
  memberId: "member:owner",
  role: "owner",
  actingForAgent: false,
  mayUseOperation: true,
} as const;
const request = {
  requester: {
    principalId: "agent:painter",
    agentId: "painter",
    sessionId: "session:one",
    displayName: "Painter",
  },
  module: "attachment:prints",
  operation: "generateImage",
  subject: {
    origin: "app",
    displayName: "Prints",
    operationLabel: "Make a picture",
  },
  source: { kind: "session" },
  access: "write",
  reversibility: "reversible",
  authorityFence: "grant:one",
  idempotencyKey: "turn:one/tool:one",
  inputJson:
    '{"settings":{"model":"painter","prompt":"A tree","width":512,"height":512}}',
  priceMilliunits: 72000,
  commandId: "work:one",
} satisfies ApprovalRequest;
const credit = {
  kind: "refused",
  reason: "unfinished",
  refusalCode: "credit_required",
  refusalDetail: "Your Team is out of credit. Add credit, then try again.",
} as const;
const done = { kind: "completed", output: { file: "tree.png" } } as const;

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "approval-credit-retry-"));
  const path = join(dir, "ledger.sqlite");
  let database = new DatabaseSync(path);
  const retired: DatabaseSync[] = [];
  let now = 100;
  const admitRetry = vi.fn<
    (record: ApprovalRecord) => ApprovalAdmissionRefusal | null
  >(() => null);
  const open = (admitted = true) => {
    const options = {
      owner: fromNodeSqlite(database),
      home: { kind: "team" as const, id: "team:retry" },
      now: () => now,
      ...(admitted && { admitRetry }),
    };
    return new ApprovalLedger(options);
  };
  let ledger = open();
  onTestFinished(() => {
    database.close();
    for (const old of retired) old.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const dispatch = vi.fn<ApprovalSubmitHost["dispatch"]>(() =>
    Promise.resolve(credit),
  );
  const recheck = vi.fn<ApprovalSubmitHost["recheck"]>(() =>
    Promise.resolve({
      kind: "authorized",
      authorityFence: request.authorityFence,
    }),
  );
  const host: ApprovalSubmitHost = { dispatch, recheck };
  const member = (actor: ApprovalAnswerer | null = human) =>
    ledger.capability({
      actor: () => Promise.resolve(actor),
      decision: () => Promise.resolve(),
    });
  const record = (id: string) => {
    const value = ledger.get(id);
    if (value === null) throw new Error("Missing record");
    return value;
  };
  const press = async (id: string) =>
    answerShown(
      ledger,
      {
        recordId: id,
        decision: "approve",
        expectedRevision: record(id).revision,
      },
      human,
    );
  const refused = async (input = request) => {
    const staged = await ledger.request(input);
    if (staged.kind !== "record") throw new Error(staged.reason);
    const id = staged.record.recordId;
    await press(id);
    ledger.expectDelivery(id, input.commandId);
    ledger.expectHold(id);
    expect(await ledger.apply(id, host)).toMatchObject(credit);
    return id;
  };
  return {
    get ledger() {
      return ledger;
    },
    host,
    dispatch,
    recheck,
    member,
    record,
    press,
    refused,
    admitRetry,
    price: (id: string) =>
      database
        .prepare("SELECT price FROM approval_prices WHERE record_id = ?")
        .get(id)?.price,
    later: () => {
      now += 86_400_000;
    },
    restart: (admitted = true, keepOld = false) => {
      if (keepOld) retired.push(database);
      else database.close();
      database = new DatabaseSync(path);
      ledger = open(admitted);
      return ledger;
    },
  };
}

it("retains the exact settings, fingerprint and original ceiling on an eligible credit-denied view", async () => {
  const f = fixture();
  const id = await f.refused();
  const view = await f
    .member()
    .get({ recordId: id, readsFingerprint: true, readsPrice: true });
  expect(view?.fingerprint).toBe(await f.ledger.fingerprint(f.record(id)));
  expect(view).toMatchObject({
    canAnswer: true,
    inputJson: request.inputJson,
    priceMilliunits: request.priceMilliunits,
    record: { state: "denied", refusalCode: "credit_required" },
  });
  expect(
    await f
      .member({ ...human, mayUseOperation: false })
      .get({ recordId: id, readsFingerprint: true, readsPrice: true }),
  ).toMatchObject({ canAnswer: false, fingerprint: null, inputJson: null });
});

it("only an explicit current human press advances the attempt and dispatches stored settings under the old ceiling", async () => {
  const f = fixture();
  const id = await f.refused();
  const original = f.record(id);
  expect(approvalAttemptKey(original)).toBe("approval:" + id);
  const reply = await f.press(id);
  expect(reply).toMatchObject({
    kind: "answered",
    record: { recordId: id, state: "approved", creditRetry: 1 },
  });
  expect(f.record(id)).not.toHaveProperty("refusalCode");
  expect(f.dispatch).toHaveBeenCalledOnce();
  f.dispatch.mockResolvedValue(done);
  expect(await f.ledger.apply(id, f.host)).toMatchObject({ kind: "applied" });
  const call = f.dispatch.mock.calls[1]?.[0];
  expect(call?.input).toEqual(JSON.parse(request.inputJson));
  expect(call?.limitMilliunits).toBe(request.priceMilliunits);
  expect(call?.record.recordId).toBe(id);
  if (call === undefined) throw new Error("No retry dispatch");
  expect(approvalAttemptKey(call.record)).toBe("approval:" + id + ":try:1");
});

it("does not retry after funding, reads, full access changes, alarms or a persisted reload", async () => {
  const f = fixture();
  const id = await f.refused();
  f.later();
  f.restart();
  f.ledger.setAutoApprove(
    {
      scope: { agentId: null },
      family: { module: null, access: "write" },
      enabled: true,
    },
    human,
  );
  await f
    .member()
    .get({ recordId: id, readsFingerprint: true, readsPrice: true });
  expect(f.ledger.pendingApplications()).toEqual([]);
  expect(f.ledger.dueWaits(10)).toEqual([]);
  expect(await f.ledger.resume(id, f.host)).toMatchObject(credit);
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(f.record(id).creditRetry).toBeUndefined();
});

it.each<ApprovalAnswerer | null>([
  { kind: "agent" },
  { kind: "key" },
  null,
  { ...human, actingForAgent: true },
  { ...human, mayUseOperation: false },
])("never lets an ineligible actor start a credit retry: %j", async (actor) => {
  const f = fixture();
  const id = await f.refused();
  const record = f.record(id);
  expect(
    await f.ledger.answer(
      {
        recordId: id,
        expectedRevision: record.revision,
        decision: "approve",
        fingerprint: await f.ledger.fingerprint(record),
      },
      actor,
    ),
  ).toMatchObject({ kind: "refused", reason: "not-eligible" });
  expect(f.dispatch).toHaveBeenCalledOnce();
});

it("uses revision and fingerprint CAS for concurrent presses and never dispatches twice after restart", async () => {
  const f = fixture();
  const id = await f.refused();
  const record = f.record(id);
  const input = {
    recordId: id,
    expectedRevision: record.revision,
    decision: "approve" as const,
    fingerprint: await f.ledger.fingerprint(record),
  };
  expect(
    await f.ledger.answer({ ...input, fingerprint: "old" }, human),
  ).toMatchObject({ kind: "refused", reason: "stale-revision" });
  const answers = await Promise.all([
    f.ledger.answer(input, human),
    f.ledger.answer(input, human),
  ]);
  expect(answers.filter((x) => x.kind === "answered")).toHaveLength(1);
  expect(f.admitRetry).toHaveBeenCalledOnce();
  f.restart();
  f.dispatch.mockResolvedValue(done);
  await Promise.all([f.ledger.apply(id, f.host), f.ledger.apply(id, f.host)]);
  f.restart();
  await f.ledger.apply(id, f.host);
  expect(f.dispatch).toHaveBeenCalledTimes(2);
  expect(f.record(id).creditRetry).toBe(1);
});

it("a claimed retry recovered after native restart is not dispatched again", async () => {
  const f = fixture();
  const id = await f.refused();
  expect(await f.press(id)).toMatchObject({ kind: "answered" });
  let resolve!: (value: ApprovalDispatchCompletion) => void;
  f.dispatch.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const applying = f.ledger.apply(id, f.host);
  await vi.waitFor(() => {
    expect(f.dispatch).toHaveBeenCalledTimes(2);
  });
  f.restart(true, true).recoverClaims();
  expect(await f.ledger.apply(id, f.host)).toMatchObject({
    reason: "outcome-unknown",
  });
  resolve(done);
  await applying;
  expect(f.record(id).state).toBe("outcome_unknown");
  expect(f.dispatch).toHaveBeenCalledTimes(2);
});

it("identical automatic resubmission under a new tool ID stays refused even with Full access on", async () => {
  const f = fixture();
  const id = await f.refused();
  f.ledger.setAutoApprove(
    {
      scope: { agentId: null },
      family: { module: null, access: "write" },
      enabled: true,
    },
    human,
  );
  expect(
    await f.ledger.submit(
      { ...request, idempotencyKey: "new/tool", priceMilliunits: 999999 },
      f.host,
    ),
  ).toMatchObject(credit);
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(f.ledger.pendingApplications()).toEqual([]);
  expect(f.record(id).creditRetry).toBeUndefined();
});

it.each(["not-granted", "fenced"] as const)(
  "rechecks changed access before a retry dispatch (%s)",
  async (reason) => {
    const f = fixture();
    const id = await f.refused();
    expect(await f.press(id)).toMatchObject({ kind: "answered" });
    f.recheck.mockResolvedValue(
      reason === "fenced"
        ? { kind: "authorized", authorityFence: "grant:changed" }
        : { kind: "refused", reason },
    );
    expect(await f.ledger.apply(id, f.host)).toMatchObject({
      kind: "refused",
      reason,
    });
    expect(f.record(id)).not.toHaveProperty("refusalCode");
    expect(f.dispatch).toHaveBeenCalledOnce();
  },
);

it("a fresh higher quote refuses this retry without raising its original allowance", async () => {
  const f = fixture();
  const id = await f.refused();
  expect(await f.press(id)).toMatchObject({ kind: "answered" });
  f.dispatch.mockResolvedValue({ kind: "over_limit", priceMilliunits: 99000 });
  expect(await f.ledger.apply(id, f.host)).toMatchObject({
    kind: "refused",
    reason: "not-executed",
  });
  expect(f.record(id).state).toBe("denied");
  expect(f.record(id).description.summary).not.toContain("$0.99");
  expect(f.price(id)).toBe(72000);
  expect(f.dispatch.mock.calls[1]?.[0].limitMilliunits).toBe(72000);
  expect(
    await f.ledger.submit(
      { ...request, idempotencyKey: "new/price", priceMilliunits: 99000 },
      f.host,
    ),
  ).toMatchObject({ kind: "refused" });
  expect(f.ledger.pendingApplications()).toEqual([]);
});

it("resets delivery, cause, wait and hold work for the new attempt and ignores stale acknowledgements", async () => {
  const f = fixture();
  const id = await f.refused();
  f.ledger.recordDeliveryCause(id, "first cause");
  f.ledger.finishDelivery(id, "delivered");
  f.ledger.finishRelease(id);
  expect(await f.press(id)).toMatchObject({ kind: "answered" });
  expect(f.ledger.dueDeliveries(10)).toEqual([]);
  f.dispatch.mockResolvedValue(credit);
  await f.ledger.apply(id, f.host);
  expect(f.ledger.dueDeliveries(10)).toMatchObject([
    { attempts: 0, cause: null, record: { creditRetry: 1 } },
  ]);
  expect(f.ledger.dueReleases(10)).toHaveLength(1);
  f.ledger.finishDelivery(id, "delivered", 0);
  f.ledger.finishRelease(id, 0);
  f.ledger.deferDelivery(id, 999999, 0);
  f.ledger.deferRelease(id, 999999, 0);
  f.ledger.recordDeliveryCause(id, "stale cause", 0);
  expect(f.ledger.dueDeliveries(10)).toMatchObject([
    { attempts: 0, cause: null },
  ]);
  expect(f.ledger.dueReleases(10)).toMatchObject([{ attempts: 0 }]);
  f.ledger.finishDelivery(id, "delivered", 1);
  f.ledger.finishRelease(id, 1);
  expect(f.ledger.dueDeliveries(10)).toEqual([]);
  expect(f.ledger.dueReleases(10)).toEqual([]);
});

it("runs host channel admission only after CAS inside the retry transaction, and fails closed without it", async () => {
  const f = fixture();
  const id = await f.refused();
  f.admitRetry.mockReturnValue({
    refusalCode: "channel_approval_limit",
    refusalDetail: "Channel is full",
  });
  expect(await f.press(id)).toMatchObject({
    kind: "refused",
    refusalCode: "channel_approval_limit",
  });
  expect(f.record(id).creditRetry).toBeUndefined();
  f.restart(false);
  expect(await f.press(id)).toMatchObject({ kind: "refused" });
  expect(f.record(id).state).toBe("denied");
});

it("a cancelled credit-denied card cannot be revived by the old press", async () => {
  const f = fixture();
  const id = await f.refused();
  const record = f.record(id);
  f.ledger.withdrawForCommand(request.requester.sessionId, request.commandId);
  expect(
    await f.ledger.answer(
      {
        recordId: id,
        decision: "approve",
        expectedRevision: record.revision,
        fingerprint: await f.ledger.fingerprint(record),
      },
      human,
    ),
  ).toMatchObject({ kind: "refused" });
  expect(f.record(id).state).toBe("withdrawn");
});

it("an old deny cannot turn the credit barrier into a new policy-paid tool call", async () => {
  const f = fixture();
  const id = await f.refused();
  const record = f.record(id);
  expect(
    await f.ledger.answer(
      { recordId: id, expectedRevision: record.revision, decision: "deny" },
      human,
    ),
  ).toMatchObject({ kind: "refused", reason: "already-answered" });
  f.ledger.setAutoApprove(
    {
      scope: { agentId: null },
      family: { module: null, access: "write" },
      enabled: true,
    },
    human,
  );
  expect(
    await f.ledger.submit(
      { ...request, idempotencyKey: "new/after-deny" },
      f.host,
    ),
  ).toMatchObject(credit);
  expect(f.dispatch).toHaveBeenCalledOnce();
});

it("stale result polling cannot finish or re-park the old attempt after an explicit retry", async () => {
  const f = fixture();
  const staged = await f.ledger.request(request);
  if (staged.kind !== "record") throw new Error("Missing initial card");
  const id = staged.record.recordId;
  await f.press(id);
  f.dispatch.mockResolvedValue({
    kind: "pending",
    retryAfterMs: 1000,
    working: true,
  });
  await f.ledger.apply(id, f.host);
  f.later();
  let resolve!: (value: ApprovalDispatchCompletion) => void;
  f.dispatch.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const old = f.ledger.resume(id, f.host);
  await vi.waitFor(() => {
    expect(f.dispatch).toHaveBeenCalledTimes(2);
  });
  f.dispatch.mockResolvedValue(credit);
  await f.ledger.resume(id, f.host);
  expect(await f.press(id)).toMatchObject({ kind: "answered" });
  f.dispatch.mockResolvedValue({
    kind: "pending",
    retryAfterMs: 1000,
    working: true,
  });
  await f.ledger.apply(id, f.host);
  const current = f.record(id);
  resolve(done);
  await old;
  expect(f.record(id)).toEqual(current);
  expect(f.ledger.readOutput(id)).toBeNull();
  f.later();
  expect(f.ledger.dueWaits(10)).toEqual([id]);
});

it("a stale recheck cannot dispatch an old provider attempt after a retry", async () => {
  const f = fixture();
  const staged = await f.ledger.request(request);
  if (staged.kind !== "record") throw new Error("Missing initial card");
  const id = staged.record.recordId;
  await f.press(id);
  f.dispatch.mockResolvedValue({ kind: "pending", retryAfterMs: 1000 });
  await f.ledger.apply(id, f.host);
  f.later();
  let ready!: () => void;
  const gate = new Promise<void>((resolve) => {
    ready = resolve;
  });
  f.recheck.mockImplementationOnce(async () => {
    await gate;
    return { kind: "authorized", authorityFence: request.authorityFence };
  });
  const stale = f.ledger.resume(id, f.host);
  f.dispatch.mockResolvedValue(credit);
  await f.ledger.resume(id, f.host);
  expect(await f.press(id)).toMatchObject({ kind: "answered" });
  ready();
  await stale;
  expect(f.dispatch).toHaveBeenCalledTimes(2);
  expect(f.record(id)).toMatchObject({ state: "approved", creditRetry: 1 });
});

it("a thrown host admission rolls back both host reservation changes and the retry", async () => {
  const f = fixture();
  const id = await f.refused();
  f.admitRetry.mockImplementation(() => {
    f.ledger.recordDeliveryCause(id, "uncommitted reservation");
    throw new Error("reservation failed");
  });
  await expect(f.press(id)).rejects.toThrow("reservation failed");
  expect(f.record(id)).toMatchObject({
    state: "denied",
    refusalCode: "credit_required",
  });
  expect(f.record(id).creditRetry).toBeUndefined();
  expect(f.ledger.dueDeliveries(10)).toMatchObject([{ cause: null }]);
});

it("another explicit retry after a second credit refusal advances once more, with no inherited backoff", async () => {
  const f = fixture();
  const id = await f.refused();
  expect(await f.press(id)).toMatchObject({ kind: "answered" });
  await f.ledger.apply(id, f.host);
  const previous = f.record(id);
  const oldAnswer = {
    recordId: id,
    decision: "approve" as const,
    expectedRevision: previous.revision,
    fingerprint: await f.ledger.fingerprint(previous),
  };
  f.ledger.deferDelivery(id, 999999, 1);
  f.ledger.deferRelease(id, 999999, 1);
  expect(await f.press(id)).toMatchObject({
    kind: "answered",
    record: { creditRetry: 2 },
  });
  expect(await f.ledger.answer(oldAnswer, human)).toMatchObject({
    kind: "refused",
  });
  await f.ledger.apply(id, f.host);
  expect(f.ledger.dueDeliveries(10)).toMatchObject([
    { attempts: 0, record: { creditRetry: 2 } },
  ]);
  expect(f.ledger.dueReleases(10)).toMatchObject([{ attempts: 0 }]);
  expect(f.price(id)).toBe(72000);
  expect(f.dispatch).toHaveBeenCalledTimes(3);
});

it("finds this Session's credit card without paging through a hundred unrelated denials", async () => {
  const f = fixture();
  for (let n = 0; n < 101; n++)
    await f.refused({
      ...request,
      requester: { ...request.requester, sessionId: "session:other" },
      idempotencyKey: "unrelated:" + String(n),
      inputJson: JSON.stringify({ n }),
    });
  const id = await f.refused();
  const page = await f.member().list({
    state: "denied",
    readsFingerprint: true,
    readsPrice: true,
    limit: 100,
    requesterSession: { agentId: "painter", sessionId: "session:one" },
    refusalCode: "credit_required",
  });
  expect(page.items.map((item) => item.record.recordId)).toEqual([id]);
  expect(page.nextCursor).toBeNull();
  const otherCause = await f.member().list({
    state: "denied",
    requesterSession: { agentId: "painter", sessionId: "session:one" },
    refusalCode: "channel_approval_limit",
  });
  expect(otherCause.items).toEqual([]);
});
