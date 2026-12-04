import { NextRequest, NextResponse } from "next/server";
import { fetchPositionSnapshot } from "@/adapter";
import {
  calculatePositionRisk,
  evaluateScenarioComparison,
} from "@/core/math";
import { ScenarioInputSchema, RangeGuardError } from "@/core/types";
import {
  handleApiError,
  requestSelectorSchema,
  resolveSelector,
  persistComparisonRecord,
  persistSnapshotRecord,
} from "@/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const raw: unknown = await request.json();
    const selector = requestSelectorSchema.parse(raw);
    const body = raw as { scenario?: unknown; question?: unknown; overrides?: unknown };
    const scenario = ScenarioInputSchema.parse(body.scenario);
    const selection = resolveSelector(selector);
    if (selection.mode === "verified_live" && (!selection.blockNumber || !selection.blockHash)) throw new RangeGuardError("INVALID_INPUT", "Live analysis requires the previously selected block number and hash.", 400);
    const snapshot = await fetchPositionSnapshot(selection);

    const risk = calculatePositionRisk(snapshot);
    const runId = `tr-compare_strategies-${Date.now()}`;
    const report = evaluateScenarioComparison(snapshot, scenario, [
      runId,
    ]);
    const comparisonId = `cmp-${snapshot.tokenId}-${snapshot.blockNumber}-${Date.now()}`;
    report.comparisonId = comparisonId;

    await persistSnapshotRecord(snapshot);
    await persistComparisonRecord(comparisonId, scenario, report);

    return NextResponse.json({
      snapshot,
      risk,
      report,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
