import { DatabaseSync } from "node:sqlite";
import { fromNodeSqlite } from "@fungi.computer/watchdog/node-sqlite";
import { expect, it, onTestFinished } from "vitest";
import {
  ApprovalLedger,
  type ApprovalAnswerer,
  type ApprovalRecord,
} from "../src/index.js";

const owner: ApprovalAnswerer = {
  kind: "human",
  memberId: "member-a",
  role: "owner",
  actingForAgent: false,
  mayUseOperation: true,
};

/** A ledger on real SQLite, with the plan SQLite chose for each list. */
function home() {
  const database = new DatabaseSync(":memory:");
  onTestFinished(() => {
    database.close();
  });
  const native = fromNodeSqlite(database);
  const plans: string[] = [];
  let now = 10;
  const ledger = new ApprovalLedger({
    owner: {
      transactionSync: (body) => native.transactionSync(body),
      sql: {
        exec: (query, ...values) => {
          if (query.includes("ORDER BY record_id LIMIT ?"))
            plans.push(
              native.sql
                .exec(`EXPLAIN QUERY PLAN ${query}`, ...values)
                .toArray()
                .map((row) => JSON.stringify(row))
                .join("\n"),
            );
          return native.sql.exec(query, ...values);
        },
      },
    },
    home: { kind: "team", id: "team-a" },
    now: () => now,
  });
  const ask = async (name: string, expiresAt: number) => {
    const staged = await ledger.request({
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
      idempotencyKey: name,
      inputJson: JSON.stringify({ name }),
      requireHumanApproval: true,
      expiresAt,
    });
    if (staged.kind !== "record") throw new Error(staged.reason);
    return staged.record;
  };
  const capability = ledger.capability({
    actor: () => Promise.resolve(owner),
    decision: () => Promise.resolve(),
  });
  return {
    ask,
    ledger,
    plans,
    at: (time: number) => {
      now = time;
    },
    list: async (state?: ApprovalRecord["state"]) =>
      (await capability.list(state === undefined ? {} : { state })).items.map(
        ({ record }) => `${record.state} ${record.recordId}`,
      ),
  };
}

it("finds what is waiting by its state, without reading every answered request", async () => {
  const { ask, list, plans } = home();
  await ask("waiting", 100);
  expect(await list("pending")).toHaveLength(1);
  expect(plans.at(-1)).toContain("approval_records_by_state");
  expect(plans.at(-1)).not.toContain("TEMP B-TREE");
  expect(await list("denied")).toEqual([]);
  expect(plans.at(-1)).toContain("approval_records_by_state");
});

it("lists a request past its deadline as expired and never as waiting", async () => {
  const { ask, at, ledger, list } = home();
  const short = await ask("short", 50);
  const long = await ask("long", 100);
  const seen = await ask("seen", 40);
  at(40);
  // Reading one stores its end; the other is only past its deadline.
  expect(ledger.get(seen.recordId)?.state).toBe("expired");
  at(50);
  expect(await list("pending")).toEqual([`pending ${long.recordId}`]);
  const ended = [short.recordId, seen.recordId].sort();
  expect(await list("expired")).toEqual(ended.map((id) => `expired ${id}`));
  expect(await list()).toHaveLength(3);
});
