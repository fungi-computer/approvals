import * as Schema from "effect/Schema";
import { DatabaseSync } from "node:sqlite";
import { fromNodeSqlite } from "@fungi.computer/watchdog/node-sqlite";
import { expect, it, onTestFinished } from "vitest";
import {
  ApprovalLedger,
  approvalsForPage,
  type ApprovalAnswerer,
  type ApprovalRequest,
} from "../src/index.js";

const action: ApprovalRequest = {
  requester: {
    principalId: "agent:worker",
    agentId: "worker",
    sessionId: "session:one",
    displayName: "Worker",
  },
  module: "app:notes",
  operation: "notes.create",
  access: "write",
  reversibility: "reversible",
  authorityFence: "grant-generation:1",
  idempotencyKey: "turn:one/tool:one/operation:0",
  inputJson: '{"text":"hello"}',
  subject: {
    origin: "app",
    displayName: "Notes",
    operationLabel: "Create a note",
  },
};
const owner: ApprovalAnswerer = {
  kind: "human",
  memberId: "owner",
  role: "owner",
  actingForAgent: false,
  mayUseOperation: true,
};
const stale = { kind: "refused", reason: "stale-revision" };
const decodeStored = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ revision: Schema.Int, state: Schema.String }),
  ),
);

/** A real store whose database itself refuses a change that keeps the revision. */
function home() {
  const database = new DatabaseSync(":memory:");
  onTestFinished(() => {
    database.close();
  });
  let now = 10;
  const sqlite = fromNodeSqlite(database);
  const open = () =>
    new ApprovalLedger({
      owner: sqlite,
      home: { kind: "team", id: "team:pages" },
      now: () => now,
    });
  const ledger = open();
  const guard = () => {
    database.exec(`
      CREATE TRIGGER record_revision BEFORE UPDATE ON approval_records
      WHEN new.record_json <> old.record_json
        AND json_extract(new.record_json, '$.revision') <= json_extract(old.record_json, '$.revision')
      BEGIN SELECT RAISE(ABORT, 'changed without a new revision'); END;
      CREATE TRIGGER input_fixed BEFORE UPDATE OF input_json ON approval_payloads
      BEGIN SELECT RAISE(ABORT, 'a stored input never changes'); END;`);
  };
  return {
    database,
    ledger,
    open,
    guard,
    pass: (ms: number) => {
      now += ms;
    },
    stored: (recordId: string) =>
      String(
        database
          .prepare("SELECT record_json FROM approval_records WHERE record_id=?")
          .get(recordId)?.record_json,
      ),
    page: (from: ApprovalLedger) =>
      approvalsForPage(
        from.capability({
          actor: () => Promise.resolve(owner),
          decision: () => Promise.resolve(),
        }),
      ),
    stage: async (key: string) => {
      const staged = await ledger.request({
        ...action,
        idempotencyKey: key,
        inputJson: JSON.stringify({ key }),
        requireHumanApproval: true,
        expiresAt: 1_000,
      });
      if (staged.kind !== "record") throw new Error(staged.reason);
      return staged.record;
    },
  };
}

it("every change to a stored request raises its revision, and an older page's approval of the earlier one is refused", async () => {
  const h = home();
  h.guard();
  const page = h.page(h.ledger);
  const changes = {
    "another requester": (id) => {
      h.ledger.noteSource(id, { kind: "channel", provider: "discord" });
    },
    "withdrawn call": (id) => {
      h.ledger.withdraw(id);
    },
    "server restart": (id) => {
      h.ledger.withdraw(id, "restarted");
    },
    denied: async (id) => {
      await page.answer({
        recordId: id,
        decision: "deny",
        expectedRevision: 1,
      });
    },
    "approved and run": async (id) => {
      await page.answer({
        recordId: id,
        decision: "approve",
        expectedRevision: 1,
      });
      const approved = decodeStored(h.stored(id));
      expect(
        await h.ledger.apply(id, {
          recheck: () => Promise.reject(new Error("unavailable")),
          dispatch: () => Promise.reject(new Error("never reached")),
        }),
      ).toEqual({ kind: "refused", reason: "outcome-unknown" });
      expect(decodeStored(h.stored(id)).revision).toBeGreaterThan(
        approved.revision,
      );
    },
    expired: (id) => {
      h.pass(2_000);
      h.ledger.get(id);
    },
  } satisfies Record<string, (recordId: string) => void | Promise<void>>;
  for (const [name, change] of Object.entries(changes)) {
    const { recordId, revision } = await h.stage(name);
    const before = h.stored(recordId);
    await change(recordId);
    expect(h.stored(recordId), name).not.toBe(before);
    expect(decodeStored(h.stored(recordId)).revision, name).toBeGreaterThan(
      revision,
    );
    const { state } = decodeStored(h.stored(recordId));
    const late = await page.answer({
      recordId,
      decision: "approve",
      expectedRevision: revision,
    });
    expect(late.kind, name).toBe("refused");
    if (state === "pending") expect(late, name).toEqual(stale);
    expect(decodeStored(h.stored(recordId)).state, name).toBe(state);
  }
});

it.each([
  [
    "a subject without its origin",
    "json_remove(record_json, '$.description.subject.origin')",
    2,
  ],
  [
    "a subject under its first name",
    "json_remove(json_set(record_json, '$.description.app', json_object('displayName', 'Notes', 'operationLabel', 'Create a note')), '$.description.subject')",
    3,
  ],
])(
  "an old store with %s: the open page is out of date, reads again, and approves",
  async (_name, older, revision) => {
    const h = home();
    const { recordId } = await h.stage("waiting");
    const untouched = await h.stage("current");
    h.database
      .prepare(
        `UPDATE approval_records SET record_json=${older} WHERE record_id=?`,
      )
      .run(recordId);
    const current = h.stored(untouched.recordId);
    h.guard();
    const page = h.page(h.open());
    const updated = h.stored(recordId);
    expect(decodeStored(updated).revision).toBe(revision);
    expect(h.stored(untouched.recordId)).toBe(current);
    // The next start finds nothing left to change.
    h.open();
    expect(h.stored(recordId)).toBe(updated);

    const answer = { recordId, decision: "approve" as const };
    expect(await page.answer({ ...answer, expectedRevision: 1 })).toEqual(
      stale,
    );
    const again = await page.get({ recordId });
    expect(again?.record).toMatchObject({
      state: "pending",
      revision,
      description: { subject: action.subject },
    });
    expect(again).not.toHaveProperty("fingerprint");
    expect(
      await page.answer({ ...answer, expectedRevision: revision }),
    ).toMatchObject({
      kind: "answered",
      view: { record: { state: "approved" } },
    });
  },
);

it("a change between the older page's answer and the approval is refused", async () => {
  const h = home();
  const { recordId, revision } = await h.stage("race");
  const live = h.ledger.capability({
    actor: () => Promise.resolve(owner),
    decision: () => Promise.resolve(),
  });
  const page = approvalsForPage({
    ...live,
    get: async (input) => {
      const view = await live.get(input);
      h.ledger.noteSource(recordId, { kind: "channel", provider: "discord" });
      return view;
    },
  });
  expect(
    await page.answer({
      recordId,
      decision: "approve",
      expectedRevision: revision,
    }),
  ).toEqual(stale);
  expect(h.ledger.get(recordId)?.state).toBe("pending");
});
