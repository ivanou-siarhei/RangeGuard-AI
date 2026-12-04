import { describe, expect, it } from "vitest";
import { config, parse } from "dotenv";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { fetchPositionSnapshot } from "@/adapter";
import { evaluateScenarioComparison } from "@/core/math";
import { ScenarioInputSchema } from "@/core/types";

const live = process.env.RANGEGUARD_TOKENROUTER_LIVE_TEST === "1";
const cost = { gasQuote: "1", swapQuote: "0", otherQuote: "0", source: "user_assumption" };
const scenario = ScenarioInputSchema.parse({ horizonDays: 7, shocksBps: [0], rebalanceTickLower: -196200, rebalanceTickUpper: -194000, feeYieldBpsPerDay: "5", cost: { rebalance: cost, exit: cost } });

describe.skipIf(!live)("TokenRouter live integration (explicit opt-in)", () => {
  it("obtains real tool calls and deterministic what-if numbers through the API", async () => {
    process.env.DATABASE_URL = "";
    config({ path: [".env.local", ".env"], quiet: true });
    process.env.BASE_URL = parse(readFileSync(".env")).BASE_URL;
    if (!process.env.OPENAI_API_KEY?.trim() || process.env.OPENAI_MODEL?.trim() !== "deepseek/deepseek-v4.1-flash-1017-free" || process.env.BASE_URL?.trim().replace(/\/$/, "") !== "https://api.tokenrouter.com/v1") throw new Error("Live test requires the catalogued free TokenRouter model and its configured key.");
    const { POST } = await import("@/app/api/agent/analyze/route");
    const request = new NextRequest("http://localhost/api/agent/analyze", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "synthetic_fixture", chainId: 8453, tokenId: "104218", scenario, question: "What if ETH falls 10% and rebalance costs double?" }),
    });
    const response = await POST(request);
    const body = await response.json();
    expect(response.status).toBe(200);
    const attempted = (body.attemptedModelTrace ?? []).map((step: { toolName: string }) => step.toolName).join(", ");
    expect(body.engineMode, `Live model fallback: ${body.fallbackReason ?? "unknown"}; completed calls: ${attempted || "none"}`).toBe("llm_tool_grounded");
    const names = body.toolTrace.map((step: { toolName: string }) => step.toolName);
    expect(new Set(names).size).toBeGreaterThanOrEqual(2);
    expect(names).toContain("get_position");
    expect(names).toContain("calculate_risk");
    expect(names).toContain("compare_strategies");
    expect(names).toContain("run_what_if");
    expect(body.toolTrace.every((step: { selectionSource: string; providerCallId?: string }) => step.selectionSource === "model" && !!step.providerCallId)).toBe(true);
    expect(body.appliedOverrides.shocksBps).toEqual([-1000]);
    expect(body.appliedOverrides.cost.rebalance.gasQuote).toBe("2");
    const snapshot = await fetchPositionSnapshot({ chainId: 8453, tokenId: "104218", mode: "synthetic_fixture" });
    const expected = evaluateScenarioComparison(snapshot, ScenarioInputSchema.parse({ ...scenario, ...body.appliedOverrides }));
    expect(body.report.results).toEqual(expected.results);
    expect(body.report.breakEven).toEqual(expected.breakEven);
    expect(body.report.toolRunIds).toEqual(body.toolTrace.map((step: { runId: string }) => step.runId));
    console.info("Real TokenRouter model-selected tool trace:", names.join(", "));
  }, 50_000);
});
