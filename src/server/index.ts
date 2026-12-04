import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { db } from "@/db";
import {
  agentToolRuns,
  comparisonReports,
  positionSnapshots,
} from "@/db/schema";
import {
  ComparisonReport,
  PositionSnapshot,
  RangeGuardError,
  ScenarioInput,
} from "@/core/types";
import { ToolRunRecord } from "@/agent";

const modeSchema = z.enum(["verified_live", "synthetic_fixture"]);
const selectorSchema = z.object({
  chainId: z.number().int().positive().optional(),
  tokenId: z.string().regex(/^\d+$/).max(78).optional(),
  mode: modeSchema.optional(),
  blockNumber: z.string().regex(/^\d+$/).max(20).nullable().optional(),
  blockHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/).nullable().optional(),
});
export const requestSelectorSchema = selectorSchema.extend({ snapshot: selectorSchema.optional() }).superRefine((value, ctx) => {
  if (!value.snapshot) return;
  for (const key of ["chainId", "tokenId", "mode", "blockNumber", "blockHash"] as const) {
    if (value[key] !== undefined && value.snapshot[key] !== undefined && value[key] !== value.snapshot[key]) {
      ctx.addIssue({ code: "custom", message: `Conflicting ${key} values`, path: [key] });
    }
  }
});
export function resolveSelector(value: z.infer<typeof requestSelectorSchema>) {
  return {
    chainId: value.chainId ?? value.snapshot?.chainId ?? 8453,
    tokenId: value.tokenId ?? value.snapshot?.tokenId ?? "104218",
    mode: value.mode ?? value.snapshot?.mode ?? "synthetic_fixture" as const,
    blockNumber: value.blockNumber ?? value.snapshot?.blockNumber ?? undefined,
    blockHash: (value.blockHash ?? value.snapshot?.blockHash ?? undefined) as `0x${string}` | undefined,
  };
}

export function handleApiError(err: unknown) {
  const correlationId = crypto.randomUUID();
  if (err instanceof ZodError || err instanceof SyntaxError) {
    return NextResponse.json({ error: { code: "INVALID_INPUT", message: "Invalid request input.", correlationId } }, { status: 400 });
  }
  if (err instanceof RangeGuardError) {
    return NextResponse.json(
      {
        error: {
          correlationId,
          code: err.code,
          message: err.message,
          details: err.details ?? {},
        },
      },
      { status: err.httpStatus }
    );
  }

  const message = "Request could not be processed.";
  return NextResponse.json(
    {
      error: {
        correlationId,
        code: "DATA_UNAVAILABLE",
        message,
      },
    },
    { status: 500 }
  );
}

export async function persistSnapshotRecord(snapshot: PositionSnapshot) {
  if (!db) return;
  try {
    const snapshotId =
      snapshot.snapshotId ??
      `snap-${snapshot.chainId}-${snapshot.tokenId}-${snapshot.blockNumber}`;
    await db
      .insert(positionSnapshots)
      .values({
        snapshotId,
        chainId: snapshot.chainId,
        positionManager: snapshot.positionManager,
        tokenId: snapshot.tokenId,
        poolId: snapshot.poolId,
        blockNumber: snapshot.blockNumber,
        blockTimestamp: snapshot.blockTimestamp,
        mode: snapshot.mode ?? "synthetic_fixture",
        verified: snapshot.mode === "verified_live",
        payload: snapshot,
      })
      .onConflictDoUpdate({
        target: positionSnapshots.snapshotId,
        set: {
          payload: snapshot,
          verified: snapshot.mode === "verified_live",
          mode: snapshot.mode ?? "synthetic_fixture",
          blockNumber: snapshot.blockNumber,
          blockTimestamp: snapshot.blockTimestamp,
        },
      });
  } catch {
    console.error("Optional persistence failed.");
  }
}

export async function persistComparisonRecord(
  comparisonId: string,
  scenarioInput: ScenarioInput,
  report: ComparisonReport
) {
  if (!db) return;
  try {
    await db
      .insert(comparisonReports)
      .values({
        comparisonId,
        snapshotId: report.snapshotId,
        scenarioId: report.scenarioId,
        status: report.status,
        scenarioInput,
        reportPayload: report,
      })
      .onConflictDoNothing();
  } catch {
    console.error("Optional persistence failed.");
  }
}

export async function persistToolTraceRecords(
  snapshotId: string,
  comparisonId: string,
  traces: ToolRunRecord[]
) {
  if (!db) return;
  try {
    for (const tr of traces) {
      await db
        .insert(agentToolRuns)
        .values({
          runId: tr.runId,
          toolName: tr.toolName,
          snapshotId,
          comparisonId,
          inputPayload: tr.input,
          outputPayload: {
            summary: tr.outputSummary,
            output: tr.output,
          },
          durationMs: tr.durationMs,
        })
        .onConflictDoNothing();
    }
  } catch {
    console.error("Optional persistence failed.");
  }
}
