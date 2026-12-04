import { z } from "zod";
import { calculatePositionRisk, evaluateScenarioComparison } from "@/core/math";
import { PositionSnapshot, RangeGuardError, ScenarioInput, ScenarioInputSchema } from "@/core/types";
import type { ToolRunRecord } from "./index";

const decimal = z.string().regex(/^\d+(\.\d+)?$/).max(80);
const cost = z.object({ gasQuote: decimal, swapQuote: decimal, otherQuote: decimal, source: z.enum(["user_assumption", "zero_baseline"]), quotedAt: z.string().max(80).nullable() }).strict();
const costPair = z.object({ rebalance: cost, exit: cost }).strict();
const scenario = z.object({
  horizonDays: z.number().positive().max(3650), shocksBps: z.array(z.number().min(-9900).max(50000)).min(1).max(9),
  rebalanceTickLower: z.number().int().min(-887272).max(887272), rebalanceTickUpper: z.number().int().min(-887272).max(887272),
  feeYieldBpsPerDay: decimal, relativeFeeEfficiency: decimal, feeTreatment: z.enum(["include_known", "principal_only"]), cost: costPair,
}).strict();
const changes = z.object({
  horizonDays: z.number().positive().max(3650).nullable(), shocksBps: z.array(z.number().min(-9900).max(50000)).min(1).max(9).nullable(),
  rebalanceTickLower: z.number().int().min(-887272).max(887272).nullable(), rebalanceTickUpper: z.number().int().min(-887272).max(887272).nullable(),
  feeYieldBpsPerDay: decimal.nullable(), relativeFeeEfficiency: decimal.nullable(), feeTreatment: z.enum(["include_known", "principal_only"]).nullable(), cost: costPair.nullable(),
}).strict();
const getPosition = z.object({ chainId: z.number().int().positive(), tokenId: z.string().regex(/^\d+$/).max(78), mode: z.enum(["synthetic_fixture", "verified_live"]) }).strict();
const calculateRisk = z.object({ snapshotId: z.string().min(1).max(160) }).strict();
const compareStrategies = z.object({ snapshotId: z.string().min(1).max(160), scenarioInput: scenario }).strict();
const runWhatIf = z.object({ comparisonId: z.string().min(1).max(160), changes }).strict();

export type AllowedToolName = "get_position" | "calculate_risk" | "compare_strategies" | "run_what_if";
const names = new Set<AllowedToolName>(["get_position", "calculate_risk", "compare_strategies", "run_what_if"]);
const toWireCost = (c: ScenarioInput["cost"]["rebalance"]) => ({ gasQuote: c.gasQuote, swapQuote: c.swapQuote, otherQuote: c.otherQuote, source: c.source, quotedAt: c.quotedAt ?? null });
export function toWireScenario(input: ScenarioInput) {
  const normalized = ScenarioInputSchema.parse(input);
  return { ...normalized, cost: { rebalance: toWireCost(normalized.cost.rebalance), exit: toWireCost(normalized.cost.exit) } };
}
function fromWireScenario(input: z.infer<typeof scenario>): ScenarioInput {
  const cleanCost = (c: z.infer<typeof cost>) => ({ gasQuote: c.gasQuote, swapQuote: c.swapQuote, otherQuote: c.otherQuote, source: c.source, ...(c.quotedAt === null ? {} : { quotedAt: c.quotedAt }) });
  return ScenarioInputSchema.parse({ ...input, cost: { rebalance: cleanCost(input.cost.rebalance), exit: cleanCost(input.cost.exit) } });
}
export function toWireChanges(input: Partial<ScenarioInput>) {
  return {
    horizonDays: input.horizonDays ?? null, shocksBps: input.shocksBps ?? null,
    rebalanceTickLower: input.rebalanceTickLower ?? null, rebalanceTickUpper: input.rebalanceTickUpper ?? null,
    feeYieldBpsPerDay: input.feeYieldBpsPerDay ?? null, relativeFeeEfficiency: input.relativeFeeEfficiency ?? null,
    feeTreatment: input.feeTreatment ?? null,
    cost: input.cost ? { rebalance: toWireCost(input.cost.rebalance), exit: toWireCost(input.cost.exit) } : null,
  };
}
function changedScenario(base: ScenarioInput, input: z.infer<typeof changes>): ScenarioInput {
  const modified: Record<string, unknown> = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== null));
  if (input.cost !== null) modified.cost = { rebalance: { ...input.cost.rebalance, quotedAt: input.cost.rebalance.quotedAt ?? undefined }, exit: { ...input.cost.exit, quotedAt: input.cost.exit.quotedAt ?? undefined } };
  return ScenarioInputSchema.parse({ ...base, ...modified });
}
const equalScenario = (a: ScenarioInput, b: ScenarioInput) => JSON.stringify(toWireScenario(a)) === JSON.stringify(toWireScenario(b));

/** Per-request state; only the selected synthetic snapshot and user-authorized scenario changes are accessible. */
export class ToolDispatcher {
  readonly trace: ToolRunRecord[] = [];
  readonly snapshots = new Map<string, PositionSnapshot>();
  readonly comparisons = new Map<string, { snapshot: PositionSnapshot; scenario: ScenarioInput; report: ReturnType<typeof evaluateScenarioComparison> }>();
  risk: ReturnType<typeof calculatePositionRisk> | null = null;
  finalReport: ReturnType<typeof evaluateScenarioComparison> | null = null;
  readonly expectedScenario: ScenarioInput;
  private readonly baseScenario: ScenarioInput;
  constructor(readonly selected: PositionSnapshot, baseScenario: ScenarioInput, readonly allowedChanges: Partial<ScenarioInput>) {
    if (!selected.snapshotId || (selected.mode !== "synthetic_fixture" && (selected.mode !== "verified_live" || !selected.blockNumber || !selected.blockHash))) throw new RangeGuardError("INVALID_INPUT", "A validated selected snapshot is required.", 400);
    this.baseScenario = ScenarioInputSchema.parse(baseScenario);
    this.expectedScenario = ScenarioInputSchema.parse({ ...this.baseScenario, ...allowedChanges });
  }
  async dispatch(name: string, raw: unknown): Promise<{ output: unknown; modelOutput: unknown }> {
    if (!names.has(name as AllowedToolName)) throw new RangeGuardError("INVALID_INPUT", "Tool is not allowed.", 400);
    if (this.trace.length >= 6) throw new RangeGuardError("AGENT_UNAVAILABLE", "Tool call limit exceeded.", 503);
    const start = Date.now(), runId = `tr-${crypto.randomUUID()}`;
    let input: Record<string, unknown>, output: unknown, modelOutput: unknown, summary: string;
    if (name === "get_position") {
      const args = getPosition.parse(raw);
      if (args.chainId !== this.selected.chainId || args.tokenId !== this.selected.tokenId || args.mode !== this.selected.mode) throw new RangeGuardError("INVALID_INPUT", "Tool selector does not match the selected snapshot.", 400);
      this.snapshots.set(this.selected.snapshotId!, this.selected);
      input = args; output = this.selected;
      // Contract symbols and metadata are deliberately omitted from model context.
      modelOutput = { snapshotId: this.selected.snapshotId, mode: this.selected.mode, chainId: this.selected.chainId, tokenId: this.selected.tokenId, feesKnown: this.selected.uncollectedFees0Raw !== null && this.selected.uncollectedFees1Raw !== null };
      summary = `Selected ${this.selected.mode} snapshot ${this.selected.snapshotId}`;
    } else if (name === "calculate_risk") {
      const args = calculateRisk.parse(raw), snapshot = this.snapshots.get(args.snapshotId);
      if (!snapshot) throw new RangeGuardError("INVALID_INPUT", "Snapshot is not available in this run.", 400);
      this.risk = calculatePositionRisk(snapshot);
      input = args; output = this.risk;
      modelOutput = { snapshotId: args.snapshotId, rangeState: this.risk.rangeState };
      summary = `Calculated risk for ${args.snapshotId}`;
    } else if (name === "compare_strategies") {
      const args = compareStrategies.parse(raw), snapshot = this.snapshots.get(args.snapshotId);
      if (!snapshot) throw new RangeGuardError("INVALID_INPUT", "Snapshot is not available in this run.", 400);
      const candidate = fromWireScenario(args.scenarioInput);
      if (!equalScenario(candidate, this.baseScenario)) throw new RangeGuardError("INVALID_INPUT", "Model supplied a scenario that was not selected by the user.", 400);
      const report = evaluateScenarioComparison(snapshot, candidate, [...this.trace.map(t => t.runId), runId]);
      const comparisonId = `cmp-${crypto.randomUUID()}`; report.comparisonId = comparisonId;
      this.comparisons.set(comparisonId, { snapshot, scenario: candidate, report }); this.finalReport = report;
      input = args; output = report;
      modelOutput = { comparisonId, snapshotId: report.snapshotId, status: report.status, scenarioId: report.scenarioId };
      summary = `Compared ${report.results.length} strategy scenarios (${report.status})`;
    } else {
      const args = runWhatIf.parse(raw), previous = this.comparisons.get(args.comparisonId);
      if (!previous) throw new RangeGuardError("INVALID_INPUT", "Comparison is not available in this run.", 400);
      const candidate = changedScenario(previous.scenario, args.changes);
      if (!equalScenario(candidate, this.expectedScenario) || equalScenario(candidate, previous.scenario)) throw new RangeGuardError("INVALID_INPUT", "What-if changes were not explicitly authorized or are empty.", 400);
      const report = evaluateScenarioComparison(previous.snapshot, candidate, [...this.trace.map(t => t.runId), runId]);
      const comparisonId = `cmp-${crypto.randomUUID()}`; report.comparisonId = comparisonId;
      this.comparisons.set(comparisonId, { snapshot: previous.snapshot, scenario: candidate, report }); this.finalReport = report;
      input = args; output = report;
      modelOutput = { comparisonId, snapshotId: report.snapshotId, status: report.status, scenarioId: report.scenarioId };
      summary = `Recomputed user-authorized what-if as ${comparisonId}`;
    }
    this.trace.push({ runId, toolName: name as AllowedToolName, selectionSource: "model", timestamp: new Date().toISOString(), durationMs: Math.max(1, Date.now() - start), input, outputSummary: summary, output });
    return { output, modelOutput };
  }
}
