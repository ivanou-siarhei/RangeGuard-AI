import { describe, expect, it } from "vitest";
import { config } from "dotenv";
import { NextRequest } from "next/server";
import { fetchPositionSnapshot } from "@/adapter";
import { evaluateScenarioComparison } from "@/core/math";
import { ScenarioInputSchema } from "@/core/types";

const live = process.env.RANGEGUARD_OPENAI_LIVE_TEST === "1";
const cost = { gasQuote: "1", swapQuote: "0", otherQuote: "0", source: "user_assumption" };
const scenario = ScenarioInputSchema.parse({ horizonDays: 7, shocksBps: [0], rebalanceTickLower: -196200, rebalanceTickUpper: -194000, feeYieldBpsPerDay: "5", cost: { rebalance: cost, exit: cost } });

describe.skipIf(!live)("OpenAI live integration (explicit opt-in; usage may be billed)", () => {
  it("checks account model access and a minimal Responses request", async () => {
    config({ path: [".env.local", ".env"], quiet: true });
    const key = process.env.OPENAI_API_KEY?.trim() ?? "";
    const model = process.env.OPENAI_MODEL?.trim() ?? "";
    if (!/^sk-(proj|svcacct)-/.test(key) || !/^[a-zA-Z0-9._:-]+$/.test(model) || process.env.OPENAI_BASE_URL?.trim() || process.env.BASE_URL?.trim()) throw new Error("A direct OpenAI key and OpenAI model ID are required; base URL variables must be empty.");
    const startModel = performance.now();
    const access = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000), redirect: "error" });
    console.info(JSON.stringify({ event: "openai_model_access", status: access.status, durationMs: Math.round(performance.now() - startModel) }));
    expect(access.status).toBe(200);
    const startResponse = performance.now();
    const smoke = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, input: "Reply OK.", max_output_tokens: 32, store: false }), signal: AbortSignal.timeout(20000), redirect: "error" });
    console.info(JSON.stringify({ event: "openai_smoke", status: smoke.status, durationMs: Math.round(performance.now() - startResponse) }));
    expect(smoke.status).toBe(200);
    expect((await smoke.json()).status).toBe("completed");
  }, 40000);
  it("returns genuine tool calls and deterministic what-if results", async () => {
    process.env.DATABASE_URL = "";
    process.env.BASE_URL = "";
    process.env.OPENAI_BASE_URL = "";
    config({ path: [".env.local", ".env"], quiet: true });
    process.env.AI_API_KEY = "";
    if (!/^sk-(proj|svcacct)-/.test(process.env.OPENAI_API_KEY ?? "") || !/^[a-zA-Z0-9._:-]+$/.test(process.env.OPENAI_MODEL ?? "")) {
      throw new Error("An OpenAI project or service-account key and OpenAI model ID are required.");
    }
    const { POST } = await import("@/app/api/agent/analyze/route");
    const res = await POST(new NextRequest("http://localhost/api/agent/analyze", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "synthetic_fixture", chainId: 8453, tokenId: "104218", scenario, question: "What if ETH falls 10% and rebalance costs double?" }),
    }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.engineMode, `OpenAI fallback: ${body.fallbackReason ?? "unknown"}`).toBe("llm_tool_grounded");
    const names = body.toolTrace.map((item: { toolName: string }) => item.toolName);
    expect(names).toEqual(expect.arrayContaining(["get_position", "calculate_risk", "compare_strategies", "run_what_if"]));
    expect(body.toolTrace.every((item: { selectionSource: string; providerCallId?: string }) => item.selectionSource === "model" && !!item.providerCallId)).toBe(true);
    const snapshot = await fetchPositionSnapshot({ chainId: 8453, tokenId: "104218", mode: "synthetic_fixture" });
    const expected = evaluateScenarioComparison(snapshot, ScenarioInputSchema.parse({ ...scenario, ...body.appliedOverrides }));
    expect(body.report.results).toEqual(expected.results);
    expect(body.report.breakEven).toEqual(expected.breakEven);
    expect(body.report.toolRunIds).toEqual(body.toolTrace.map((item: { runId: string }) => item.runId));
  }, 50_000);
});
