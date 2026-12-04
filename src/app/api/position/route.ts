import { NextRequest, NextResponse } from "next/server";
import { fetchPositionSnapshot } from "@/adapter";
import { RangeGuardError } from "@/core/types";
import { calculatePositionRisk } from "@/core/math";
import { handleApiError, persistSnapshotRecord } from "@/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const chainIdParam = searchParams.get("chainId") ?? "8453";
    const tokenId = searchParams.get("tokenId") ?? "104218";
    const modeParam = searchParams.get("mode");
    if (modeParam !== null && modeParam !== "verified_live" && modeParam !== "synthetic_fixture") throw new RangeGuardError("INVALID_INPUT", "Invalid mode.", 400);
    const mode = modeParam ?? "synthetic_fixture";

    const chainId = Number(chainIdParam);
    const snapshot = await fetchPositionSnapshot({
      chainId,
      tokenId,
      mode,
    });

    const risk = calculatePositionRisk(snapshot);
    await persistSnapshotRecord(snapshot);

    return NextResponse.json({
      snapshot,
      risk,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
