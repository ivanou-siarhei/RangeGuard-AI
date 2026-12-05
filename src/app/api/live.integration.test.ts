import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { fetchPositionSnapshot } from "@/adapter";
import { evaluateScenarioComparison } from "@/core/math";
import { ScenarioInputSchema } from "@/core/types";
import { config } from "dotenv";

describe.skipIf(process.env.RANGEGUARD_REQUESTED_LIVE_TEST !== "1")("pinned live scenario and agent", () => {
  it("revalidates the selected block and ignores client financial fields", async () => {
    process.env.DATABASE_URL = "";
    process.env.OPENAI_API_KEY = " ";
    process.env.BASE_RPC_URL = "https://base-rpc.publicnode.com";
    const snapshot = await fetchPositionSnapshot({ chainId: 8453, tokenId: "3263046", mode: "verified_live" });
    expect(snapshot.uncollectedFees0Raw).not.toBeNull();
    const step = snapshot.tickSpacing;
    const cost = { gasQuote: "0", swapQuote: "0", otherQuote: "0", source: "zero_baseline" };
    const scenario = ScenarioInputSchema.parse({ horizonDays: 7, shocksBps: [-1000, 0, 1000], rebalanceTickLower: Math.floor((snapshot.tickCurrent - 1000) / step) * step, rebalanceTickUpper: Math.ceil((snapshot.tickCurrent + 1000) / step) * step, feeYieldBpsPerDay: "5", cost: { rebalance: cost, exit: cost } });
    const altered = { ...snapshot, principal0Raw: "999999999999999999999999" };
    const make = (snap: unknown) => new NextRequest("http://localhost/api/scenarios", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ snapshot: snap, scenario }) });
    const { POST: scenarios } = await import("./scenarios/route");
    const response = await scenarios(make(altered)); const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.snapshot.blockHash).toBe(snapshot.blockHash);
    expect(body.snapshot.principal0Raw).toBe(snapshot.principal0Raw);
    expect(body.report.results).toEqual(evaluateScenarioComparison(snapshot, scenario).results);
    const { POST: agent } = await import("./agent/analyze/route");
    const agentResponse = await agent(make(altered)); const analysis = await agentResponse.json();
    expect(agentResponse.status).toBe(200);
    expect(analysis.engineMode).toBe("deterministic_templated_core");
    expect(analysis.report.snapshotId).toBe(snapshot.snapshotId);
    expect(analysis.narrative).toContain("Verified live snapshot");
    const bad = await scenarios(make({ ...snapshot, blockHash: `0x${"ff".repeat(32)}` }));
    expect(bad.status).toBe(409);
    expect((await bad.json()).error.code).toBe("STALE_OR_INCONSISTENT_SNAPSHOT");
  }, 60000);
});

describe.skipIf(process.env.RANGEGUARD_LIVE_AGENT_TEST !== "1")("live position with TokenRouter", () => {
  it("uses model-selected read-only calls on the pinned live block", async () => {
    process.env.DATABASE_URL = "";
    process.env.BASE_RPC_URL = "https://base-rpc.publicnode.com";
    config({ path: [".env.local", ".env"], quiet: true });
    const key = process.env.AI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim();
    const model = process.env.AI_API_KEY?.trim() ? process.env.AI_MODEL?.trim() : process.env.OPENAI_MODEL?.trim();
    if (!key || model !== "deepseek/deepseek-v4.1-flash-1017-free" || process.env.OPENAI_BASE_URL?.trim().replace(/\/$/, "") !== "https://api.tokenrouter.com/v1") throw new Error("This test requires the catalogued free TokenRouter model.");
    const snapshot = await fetchPositionSnapshot({ chainId: 8453, tokenId: "3263046", mode: "verified_live" });
    const cost = { gasQuote: "1", swapQuote: "0", otherQuote: "0", source: "user_assumption" };
    const step = snapshot.tickSpacing;
    const scenario = ScenarioInputSchema.parse({ horizonDays: 7, shocksBps: [-1000, 0, 1000], rebalanceTickLower: Math.floor((snapshot.tickCurrent - 1000) / step) * step, rebalanceTickUpper: Math.ceil((snapshot.tickCurrent + 1000) / step) * step, feeYieldBpsPerDay: "5", cost: { rebalance: cost, exit: cost } });
    const { POST: agent } = await import("./agent/analyze/route");
    const res = await agent(new NextRequest("http://localhost/api/agent/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ snapshot, scenario, question: "For the -10% ETH price scenario, compare HOLD and REBALANCE using the current assumptions. Explain the break-even result and which strategy has higher terminal wealth." }) }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.engineMode, `Provider fallback: ${body.fallbackReason ?? "unknown"}`).toBe("llm_tool_grounded");
    expect(body.report.snapshotId).toBe(snapshot.snapshotId);
    expect(body.toolTrace.map((x: { toolName: string }) => x.toolName)).toEqual(expect.arrayContaining(["get_position", "calculate_risk", "compare_strategies"]));
    expect(body.report.results.some((row: { shockBps: number }) => row.shockBps === -1000)).toBe(true);
    expect(body.toolTrace.every((x: { selectionSource: string }) => x.selectionSource === "model")).toBe(true);
  }, 120000);
});
