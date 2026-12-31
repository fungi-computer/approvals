import { DatabaseSync } from "node:sqlite";
import { fromNodeSqlite } from "@fungi.computer/watchdog/node-sqlite";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  ApprovalLedger,
  DEFAULT_APPROVAL_EXPIRY_MS,
  type ApprovalAnswerer,
  type ApprovalDispatchCompletion,
  type ApprovalRequest,
  type ApprovalSubmitHost,
} from "../src/index.js";
import { answerShown } from "./answer-shown.js";
import { approvalCostText } from "../src/text.js";

const owner: ApprovalAnswerer = {
  kind: "human",
  memberId: "member:owner",
  role: "owner",
  actingForAgent: false,
  mayUseOperation: true,
};

let calls = 0;
function write(overrides: Partial<ApprovalRequest> = {}): ApprovalRequest {
  calls += 1;
  return {
    requester: {
      principalId: "agent:worker",
      agentId: "worker",
      sessionId: "session:one",
      displayName: "Worker",
    },
    module: "attachment:prints",
    operation: "generateImage",
    access: "write",
    reversibility: "reversible",
    authorityFence: "fence",
    idempotencyKey: `call:${String(calls)}`,
    inputJson: "{}",
    commandId: "command:one",
    priceMilliunits: 54_000,
    summary: "The App Prints says: One song.",
    ...overrides,
  };
}

/** A home where every write waits for a person, on a clock the test moves. */
function home() {
  const database = new DatabaseSync(":memory:");
  onTestFinished(() => {
    database.close();
  });
  let now = 10;
  const ledger = new ApprovalLedger({
    owner: fromNodeSqlite(database),
    home: { kind: "team", id: "home" },
    now: () => now,
  });
  const card = (recordId: string) => {
    const record = ledger.get(recordId);
    if (record === null) throw new Error("No card");
    return record;
  };
  const answer = async (recordId: string, decision: "approve" | "deny") =>
    answerShown(
      ledger,
      { recordId, decision, expectedRevision: card(recordId).revision },
      owner,
    );
  return {
    ledger,
    card,
    answer,
    now: () => now,
    later: (ms: number) => {
      now += ms;
    },
  };
}

function host(...completions: ApprovalDispatchCompletion[]) {
  const limits: (number | undefined)[] = [];
  const ports: ApprovalSubmitHost = {
    recheck: () =>
      Promise.resolve({ kind: "authorized", authorityFence: "fence" }),
    dispatch: ({ limitMilliunits }) => {
      limits.push(limitMilliunits);
      const next = completions.shift();
      if (next === undefined) throw new Error("No completion left");
      return Promise.resolve(next);
    },
  };
  return { ports, limits };
}

const done = { kind: "completed", output: "song" } as const;
const over = (priceMilliunits: number) =>
  ({ kind: "over_limit", priceMilliunits }) as const;

async function staged(
  ledger: ApprovalLedger,
  ports: ApprovalSubmitHost,
  request = write(),
) {
  const result = await ledger.submit(request, ports);
  if (result.kind !== "pending_approval") throw new Error(result.kind);
  return result;
}

describe("a priced card", () => {
  it("transports the exact current quote through the member approval view", async () => {
    const { ledger, answer } = home();
    const { ports } = host(over(60_001), done);
    const { recordId } = await staged(ledger, ports);
    const approvals = ledger.capability({
      actor: () => Promise.resolve(owner),
      decision: () => Promise.resolve(),
    });
    const read = () =>
      approvals.get({ recordId, readsFingerprint: true, readsPrice: true });
    expect(
      await approvals.get({ recordId, readsFingerprint: true }),
    ).not.toHaveProperty("priceMilliunits");
    expect(await read()).toMatchObject({
      priceMilliunits: 54_000,
      record: { state: "pending" },
    });
    await answer(recordId, "approve");
    // A quote is a preview only while the person can still answer the card.
    expect(await read()).not.toHaveProperty("priceMilliunits");
    await ledger.apply(recordId, ports);
    expect(await read()).toMatchObject({
      priceMilliunits: 60_001,
      record: { state: "pending" },
    });
    await answer(recordId, "deny");
    expect(await read()).not.toHaveProperty("priceMilliunits");
  });

  it("does not turn summary words, expired cards or unavailable authority into a quote", async () => {
    const { ledger, later } = home();
    const { priceMilliunits, ...unpriced } = write();
    expect(priceMilliunits).toBe(54_000);
    const { recordId } = await staged(ledger, host().ports, {
      ...unpriced,
      summary: "Price: $99.00 of Team credit. Usual price: $1.00.",
    });
    const approvals = ledger.capability({
      actor: () => Promise.resolve(owner),
      decision: () => Promise.resolve(),
    });
    expect(
      await approvals.get({ recordId, readsPrice: true }),
    ).not.toHaveProperty("priceMilliunits");
    const priced = await staged(ledger, host().ports);
    const forbidden = ledger.capability({
      actor: () => Promise.resolve({ ...owner, mayUseOperation: false }),
      decision: () => Promise.resolve(),
    });
    expect(
      await forbidden.get({ recordId: priced.recordId, readsPrice: true }),
    ).not.toHaveProperty("priceMilliunits");
    later(DEFAULT_APPROVAL_EXPIRY_MS);
    expect(
      await approvals.get({ recordId: priced.recordId, readsPrice: true }),
    ).not.toHaveProperty("priceMilliunits");
  });

  it("says the price, holds Approve to it and asks again if it rises", async () => {
    const { ledger, card, answer } = home();
    const { ports, limits } = host(over(60_000), done);
    const { recordId, description } = await staged(ledger, ports);
    expect(description.summary).toBe(
      "Price: $0.54 of Team credit. The App Prints says: One song.",
    );
    await answer(recordId, "approve");
    expect(await ledger.apply(recordId, ports)).toMatchObject({
      kind: "refused",
      reason: "pending",
    });
    expect(card(recordId)).toMatchObject({
      state: "pending",
      by: null,
      description: {
        summary:
          "The price is now $0.60 of Team credit (it was $0.54). The App Prints says: One song.",
      },
    });
    expect(await answer(recordId, "approve")).toMatchObject({
      kind: "answered",
    });
    expect(await ledger.apply(recordId, ports)).toMatchObject({
      kind: "applied",
    });
    expect(limits).toEqual([54_000, 60_000]);
  });

  it("preserves the base persisted sentence and its fingerprint at fractional cents", async () => {
    const { ledger } = home();
    const { recordId } = await staged(
      ledger,
      host().ports,
      write({ priceMilliunits: 101 }),
    );
    const record = ledger.get(recordId);
    if (!record) throw new Error("Missing staged record");
    const summary =
      "Price: $0.002 of Team credit. The App Prints says: One song.";
    expect(await ledger.fingerprint(record)).toBe(
      await ledger.fingerprint({
        ...record,
        description: { ...record.description, summary },
      }),
    );
    expect(record.description.summary).toBe(summary);
  });

  it.each([
    [0, "$0.00"],
    [1, "$0.00001"],
    [99, "$0.00099"],
    [100, "$0.001"],
    [101, "$0.00101"],
    [4_001, "$0.04001"],
    [4_000, "$0.04"],
    [54_000, "$0.54"],
    [99_999, "$0.99999"],
    [1_362_049, "$13.62049"],
    [Number.MAX_SAFE_INTEGER, "$90071992547.40991"],
  ])("shows exactly %i in display-only Cost: %s", (price, shown) => {
    expect(approvalCostText(price)).toBe(`Up to ${shown} of Team credit`);
  });

  it("says what is already spent on a reopened card, once", async () => {
    const { ledger, card, answer } = home();
    const { ports } = host(
      { ...over(60_000), spentMilliunits: 20_000 },
      { ...over(70_000), spentMilliunits: 40_000 },
    );
    const { recordId } = await staged(ledger, ports);
    for (const summary of [
      "The price is now $0.60 of Team credit (it was $0.54). Already spent: $0.20, kept even if you deny. The App Prints says: One song.",
      "The price is now $0.70 of Team credit (it was $0.60). Already spent: $0.40, kept even if you deny. The App Prints says: One song.",
    ]) {
      await answer(recordId, "approve");
      await ledger.apply(recordId, ports);
      expect(card(recordId).description.summary).toBe(summary);
    }
  });

  it("gives a reopened card a full day, also when the first was nearly over", async () => {
    const { ledger, card, answer, later, now } = home();
    const { ports } = host(over(60_000), done);
    const { recordId } = await staged(ledger, ports);
    later(DEFAULT_APPROVAL_EXPIRY_MS - 1);
    await answer(recordId, "approve");
    await ledger.apply(recordId, ports);
    expect(card(recordId).expiresAt).toBe(now() + DEFAULT_APPROVAL_EXPIRY_MS);
    later(60_000);
    expect(card(recordId).state).toBe("pending");
    expect(await answer(recordId, "approve")).toMatchObject({
      kind: "answered",
    });
  });

  it("asks a person when a later ask of sent work finds the price gone up", async () => {
    const { ledger, card, answer, later } = home();
    const { ports, limits } = host(
      { kind: "pending", retryAfterMs: 1_000, working: true },
      over(60_000),
      done,
    );
    const { recordId } = await staged(ledger, ports);
    await answer(recordId, "approve");
    expect(await ledger.apply(recordId, ports)).toMatchObject({
      kind: "waiting",
    });
    later(1_000);
    expect(await ledger.resume(recordId, ports)).toMatchObject({
      kind: "refused",
      reason: "pending",
    });
    expect(card(recordId)).toMatchObject({ state: "pending", by: null });
    expect(ledger.dueWaits(1)).toEqual([]);
    await answer(recordId, "approve");
    expect(await ledger.apply(recordId, ports)).toMatchObject({
      kind: "applied",
    });
    expect(limits).toEqual([54_000, 54_000, 60_000]);
  });

  it("closes a reopened card on Deny", async () => {
    const { ledger, card, answer } = home();
    const { ports } = host(over(60_000));
    const { recordId } = await staged(ledger, ports);
    await answer(recordId, "approve");
    await ledger.apply(recordId, ports);
    expect(await answer(recordId, "deny")).toMatchObject({ kind: "answered" });
    expect(card(recordId).state).toBe("denied");
  });

  it("leaves an unpriced card and its call without a price or a limit", async () => {
    const { ledger, answer } = home();
    const { ports, limits } = host(done);
    const { priceMilliunits, ...unpriced } = write();
    expect(priceMilliunits).toBe(54_000);
    const { recordId, description } = await staged(ledger, ports, unpriced);
    expect(description.summary).toBe("The App Prints says: One song.");
    await answer(recordId, "approve");
    await ledger.apply(recordId, ports);
    expect(limits).toEqual([undefined]);
  });
});
