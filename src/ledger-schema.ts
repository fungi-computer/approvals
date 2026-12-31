/** SQL owned here; execution order and conditions stay with the caller. */
export const ledgerSchema = {
  createApprovalRules:
    "CREATE TABLE IF NOT EXISTS approval_rules (home_key TEXT NOT NULL, rule_key TEXT NOT NULL, agent_id TEXT, module_id TEXT, access_class TEXT NOT NULL, enabled INTEGER NOT NULL, set_by TEXT NOT NULL, set_at INTEGER NOT NULL, PRIMARY KEY (home_key, rule_key))",
  createApprovalRecords:
    "CREATE TABLE IF NOT EXISTS approval_records (home_key TEXT NOT NULL, record_id TEXT NOT NULL, record_json TEXT NOT NULL, PRIMARY KEY (home_key, record_id))",
  createApprovalRecordsByState:
    "CREATE INDEX IF NOT EXISTS approval_records_by_state ON approval_records (home_key, json_extract(record_json, '$.state'), record_id)",
  createApprovalPrices:
    "CREATE TABLE IF NOT EXISTS approval_prices (home_key TEXT NOT NULL, record_id TEXT NOT NULL, price INTEGER NOT NULL, line TEXT NOT NULL, PRIMARY KEY (home_key, record_id))",
  createApprovalPayloads:
    "CREATE TABLE IF NOT EXISTS approval_payloads (home_key TEXT NOT NULL, record_id TEXT NOT NULL, input_json TEXT NOT NULL, output_json TEXT, PRIMARY KEY (home_key, record_id))",
  createApprovalWaits:
    "CREATE TABLE IF NOT EXISTS approval_waits (home_key TEXT NOT NULL, record_id TEXT NOT NULL, next_at INTEGER NOT NULL, deadline INTEGER NOT NULL, detail TEXT, working INTEGER NOT NULL, PRIMARY KEY (home_key, record_id))",
  createApprovalCommands:
    "CREATE TABLE IF NOT EXISTS approval_commands (home_key TEXT NOT NULL, record_id TEXT NOT NULL, command_id TEXT NOT NULL, PRIMARY KEY (home_key, record_id, command_id))",
  createApprovalDeliveryWork:
    "CREATE TABLE IF NOT EXISTS approval_delivery_work (home_key TEXT NOT NULL, record_id TEXT NOT NULL, unknown_cause INTEGER NOT NULL CHECK (unknown_cause IN (0,1)), PRIMARY KEY (home_key, record_id))",
  createApprovalHolds:
    "CREATE TABLE IF NOT EXISTS approval_holds (home_key TEXT NOT NULL, record_id TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL, next_at INTEGER NOT NULL, PRIMARY KEY (home_key, record_id))",
  createApprovalDeliveries:
    "CREATE TABLE IF NOT EXISTS approval_deliveries (home_key TEXT NOT NULL, record_id TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL, next_at INTEGER NOT NULL, cause TEXT, PRIMARY KEY (home_key, record_id))",
};
