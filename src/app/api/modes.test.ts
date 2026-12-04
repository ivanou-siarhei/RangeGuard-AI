import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { RangeGuardError } from "@/core/types";

vi.mock("@/adapter/live", () => ({ fetchVerifiedLivePosition: vi.fn(async () => { throw new RangeGuardError("DATA_UNAVAILABLE", "RPC unavailable", 503); }) }));
import { fetchVerifiedLivePosition } from "@/adapter/live";
import { GET as position } from "./position/route";
import { POST as scenarios } from "./scenarios/route";

describe("fixture and live isolation", () => {
  it("keeps fixture position and scenario available after a live RPC failure", async () => {
    const get = (mode: string, tokenId: string) => position(new NextRequest(`http://localhost/api/position?mode=${mode}&tokenId=${tokenId}`));
    const live = await get("verified_live", "3263046");
    expect(live.status).toBe(503);
    expect((await live.json()).error.code).toBe("DATA_UNAVAILABLE");
    const fixture = await get("synthetic_fixture", "104218");
    const body = await fixture.json();
    expect(fixture.status).toBe(200);
    expect(body.snapshot).toMatchObject({ mode: "synthetic_fixture", tokenId: "104218", blockNumber: null });
    expect(fetchVerifiedLivePosition).toHaveBeenCalledTimes(1);
    const cost = { gasQuote: "1", swapQuote: "0", otherQuote: "0", source: "user_assumption" };
    const scenario = { horizonDays: 7, shocksBps: [0], rebalanceTickLower: -196200, rebalanceTickUpper: -194000, feeYieldBpsPerDay: "5", cost: { rebalance: cost, exit: cost } };
    const response = await scenarios(new NextRequest("http://localhost/api/scenarios", { method: "POST", body: JSON.stringify({ snapshot: body.snapshot, scenario }), headers: { "content-type": "application/json" } }));
    expect(response.status).toBe(200);
    expect((await response.json()).report.status).toBe("CONDITIONAL");
    expect(fetchVerifiedLivePosition).toHaveBeenCalledTimes(1);
    expect((await get("synthetic_fixture", "999999")).status).toBe(404);
  });
});
