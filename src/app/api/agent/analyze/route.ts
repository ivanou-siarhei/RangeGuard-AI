import { NextRequest, NextResponse } from "next/server";
import { fetchPositionSnapshot } from "@/adapter";
import { runRangeGuardAgent } from "@/agent";
import { ScenarioInputSchema, RangeGuardError } from "@/core/types";
import { z } from "zod";
import {
  handleApiError,
  requestSelectorSchema,
  resolveSelector,
  persistComparisonRecord,
  persistToolTraceRecords,
} from "@/server";

export const dynamic = "force-dynamic";

const overrideSchema = z.object({ horizonDays: z.unknown().optional(), shocksBps: z.unknown().optional(), rebalanceTickLower: z.unknown().optional(), rebalanceTickUpper: z.unknown().optional(), feeYieldBpsPerDay: z.unknown().optional(), relativeFeeEfficiency: z.unknown().optional(), feeTreatment: z.unknown().optional(), cost: z.unknown().optional() }).strict();

async function limitedJson(request: NextRequest): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > 32768) throw new RangeGuardError("INVALID_INPUT", "Request body is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new RangeGuardError("INVALID_INPUT", "Request body is required.", 400);
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    while (true) {
      const item = await reader.read(); if (item.done) break;
      length += item.value.byteLength;
      if (length > 32768) { await reader.cancel(); throw new RangeGuardError("INVALID_INPUT", "Request body is too large.", 413); }
      chunks.push(item.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function POST(request: NextRequest) {
  const diagnosticRunId = crypto.randomUUID();
  const started = performance.now();
  const log = (event: string, fields: Record<string, string | number> = {}) => console.info(JSON.stringify({ component: "agent_route", event, runId: diagnosticRunId, elapsedMs: Math.round(performance.now() - started), ...fields }));
  log("request_started");
  try {
    const raw: unknown = await limitedJson(request);
    const selector = requestSelectorSchema.parse(raw);
    const body = raw as { scenario?: unknown; question?: unknown; overrides?: unknown };
    const scenario = ScenarioInputSchema.parse(body.scenario);
    if (body.question !== undefined && (typeof body.question !== "string" || body.question.length > 2000)) {
      throw new RangeGuardError("INVALID_INPUT", "Question must be a string of at most 2000 characters.", 400);
    }
    const selection = resolveSelector(selector);
    if (selection.mode === "verified_live" && (!selection.blockNumber || !selection.blockHash)) throw new RangeGuardError("INVALID_INPUT", "Live analysis requires the previously selected block number and hash.", 400);
    const snapshotStarted = performance.now();
    const snapshot = await fetchPositionSnapshot(selection);
    log("snapshot_loaded", { durationMs: Math.round(performance.now() - snapshotStarted), mode: snapshot.mode ?? "unknown" });
    const overrides = body.overrides === undefined ? undefined : overrideSchema.parse(body.overrides);
    const parsedOverrides = overrides && ScenarioInputSchema.parse({ ...scenario, ...overrides });
    const explicitOverrides = overrides && parsedOverrides ? Object.fromEntries(Object.keys(overrides).map(key => [key, parsedOverrides[key as keyof typeof parsedOverrides]])) : undefined;
    const analysis = await runRangeGuardAgent({
      snapshot,
      scenario,
      question: typeof body.question === "string" ? body.question : undefined,
      explicitOverrides,
      diagnosticRunId,
    });

    await persistComparisonRecord(
      analysis.comparisonId,
      { ...scenario, ...analysis.appliedOverrides },
      analysis.report
    );
    await persistToolTraceRecords(
      analysis.report.snapshotId,
      analysis.comparisonId,
      analysis.toolTrace
    );

    log("request_completed", { engineMode: analysis.engineMode });
    return NextResponse.json(analysis);
  } catch (err) {
    log("request_failed");
    return handleApiError(err);
  }
}
