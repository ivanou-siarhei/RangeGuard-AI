import { describe, expect, it } from "vitest";
import { config, parse } from "dotenv";
import { existsSync, readFileSync } from "node:fs";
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
    // Vite reserves BASE_URL and may replace it with "/" in test workers.
    const fileBase = [".env.local", ".env"].filter(existsSync).map(file => { const env = parse(readFileSync(file)); return env.OPENAI_BASE_URL || env.BASE_URL; }).find(Boolean);
    if (fileBase?.trim().replace(/\/$/, "") === "https://api.tokenrouter.com/v1" && !process.env.OPENAI_BASE_URL?.trim()) process.env.BASE_URL = "https://api.tokenrouter.com/v1";
    const key = process.env.AI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim();
    const model = process.env.AI_API_KEY?.trim() ? process.env.AI_MODEL?.trim() : process.env.OPENAI_MODEL?.trim();
    const gateway = (process.env.OPENAI_BASE_URL?.trim() || process.env.BASE_URL?.trim())?.replace(/\/$/, "");
    if (!key || model !== "deepseek/deepseek-v4.1-flash-1017-free" || gateway !== "https://api.tokenrouter.com/v1") throw new Error(`Live test configuration missing: key=${!!key}, freeModel=${model === "deepseek/deepseek-v4.1-flash-1017-free"}, gateway=${gateway === "https://api.tokenrouter.com/v1"}.`);
    const started = performance.now();
    const smoke = await fetch("https://api.tokenrouter.com/v1/responses", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ model, input: "Reply OK.", max_output_tokens: 32, store: false }), redirect: "error", signal: AbortSignal.timeout(20000) });
    console.info(JSON.stringify({ event: "tokenrouter_smoke", status: smoke.status, durationMs: Math.round(performance.now() - started) }));
    expect(smoke.status).toBe(200);
    expect((await smoke.json()).status).toBe("completed");
    const { POST } = await import("@/app/api/agent/analyze/route");
    const simpleResponse = await POST(new NextRequest("http://localhost/api/agent/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "synthetic_fixture", chainId: 8453, tokenId: "104218", scenario, question: "Compare the strategies." }) }));
    const simple = await simpleResponse.json();
    console.info(JSON.stringify({ event: "tokenrouter_simple_result", mode: simple.engineMode, fallback: simple.fallbackReason ?? null, modelCalls: simple.attemptedModelTrace?.length ?? simple.toolTrace?.length }));
    const request = new NextRequest("http://localhost/api/agent/analyze", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "synthetic_fixture", chainId: 8453, tokenId: "104218", scenario, question: "What if fee yield is 8.5 bps/day over 14 days?" }),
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
    expect(body.appliedOverrides.horizonDays).toBe(14);
    expect(body.appliedOverrides.feeYieldBpsPerDay).toBe("8.5");
    const snapshot = await fetchPositionSnapshot({ chainId: 8453, tokenId: "104218", mode: "synthetic_fixture" });
    const expected = evaluateScenarioComparison(snapshot, ScenarioInputSchema.parse({ ...scenario, ...body.appliedOverrides }));
    expect(body.report.results).toEqual(expected.results);
    expect(body.report.breakEven).toEqual(expected.breakEven);
    expect(body.report.toolRunIds).toEqual(body.toolTrace.map((step: { runId: string }) => step.runId));
    expect(simpleResponse.status).toBe(200);
    expect(simple.engineMode, `Simple fallback: ${simple.fallbackReason ?? "unknown"}`).toBe("llm_tool_grounded");
    console.info("Real TokenRouter model-selected tool trace:", names.join(", "));
  }, 190_000);
});
