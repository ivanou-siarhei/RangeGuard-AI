import {
  pgTable,
  text,
  integer,
  timestamp,
  jsonb,
  boolean,
} from "drizzle-orm/pg-core";

export const positionSnapshots = pgTable("position_snapshots", {
  snapshotId: text("snapshot_id").primaryKey(),
  chainId: integer("chain_id").notNull(),
  positionManager: text("position_manager").notNull(),
  tokenId: text("token_id").notNull(),
  poolId: text("pool_id").notNull(),
  blockNumber: text("block_number"),
  blockTimestamp: text("block_timestamp"),
  mode: text("mode").notNull(), // 'verified_live' | 'synthetic_fixture'
  verified: boolean("verified").notNull().default(false),
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const comparisonReports = pgTable("comparison_reports", {
  comparisonId: text("comparison_id").primaryKey(),
  snapshotId: text("snapshot_id").notNull(),
  scenarioId: text("scenario_id").notNull(),
  status: text("status").notNull(), // 'CONDITIONAL' | 'NO_CLEAR_WINNER' | 'INSUFFICIENT_DATA'
  scenarioInput: jsonb("scenario_input").notNull(),
  reportPayload: jsonb("report_payload").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const agentToolRuns = pgTable("agent_tool_runs", {
  runId: text("run_id").primaryKey(),
  toolName: text("tool_name").notNull(),
  snapshotId: text("snapshot_id"),
  comparisonId: text("comparison_id"),
  inputPayload: jsonb("input_payload").notNull(),
  outputPayload: jsonb("output_payload").notNull(),
  durationMs: integer("duration_ms").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
