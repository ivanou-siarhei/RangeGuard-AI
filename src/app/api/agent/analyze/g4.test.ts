import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { fetchPositionSnapshot } from "@/adapter";
import { evaluateScenarioComparison } from "@/core/math";
import { ScenarioInputSchema } from "@/core/types";
import { POST } from "./route";

const fakeKey = "sk-test-key-offline-only";
const cost = { gasQuote: "1", swapQuote: "0", otherQuote: "0", source: "user_assumption" };
const scenario = ScenarioInputSchema.parse({ horizonDays: 7, shocksBps: [0], rebalanceTickLower: -196200, rebalanceTickUpper: -194000, feeYieldBpsPerDay: "5", cost: { rebalance: cost, exit: cost } });
const question = "What if ETH falls 10% and rebalance costs double?";
const response = (output: unknown[]) => ({ status: "completed", output, usage: { input_tokens: 100, output_tokens: 50 } });
const call = (name: string, args: unknown, id: string) => ({ type: "function_call", name, call_id: id, arguments: JSON.stringify(args) });
const request = (body: unknown) => new NextRequest("http://localhost/api/agent/analyze", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("G4 agent HTTP route with offline provider stub", () => {
  it("routes OPENAI_BASE_URL and the renamed credential pair to TokenRouter", async () => {
    vi.stubEnv("AI_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "configured-tokenrouter-secret");
    vi.stubEnv("OPENAI_MODEL", "deepseek/deepseek-v4.1-flash-1017-free");
    vi.stubEnv("OPENAI_BASE_URL", "https://api.tokenrouter.com/v1");
    vi.stubEnv("BASE_URL", "https://invalid.example/v1");
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response("private upstream body", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const body = await (await POST(request({ mode: "synthetic_fixture", tokenId: "104218", scenario, question }))).json();
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.tokenrouter.com/v1/responses");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer configured-tokenrouter-secret");
    expect(JSON.parse(String(init.body)).model).toBe("deepseek/deepseek-v4.1-flash-1017-free");
    expect(body.engineMode).toBe("deterministic_templated_core");
    expect(JSON.stringify(body)).not.toContain("configured-tokenrouter-secret");
    expect(JSON.stringify(body)).not.toContain("private upstream body");
  });
  it("rejects an unsupported OPENAI_BASE_URL without sending credentials", async () => {
    vi.stubEnv("AI_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", fakeKey);
    vi.stubEnv("OPENAI_MODEL", "deepseek/deepseek-v4.1-flash-1017-free");
    vi.stubEnv("OPENAI_BASE_URL", "https://invalid.example/v1");
    vi.stubEnv("BASE_URL", "https://api.tokenrouter.com/v1");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const body = await (await POST(request({ mode: "synthetic_fixture", tokenId: "104218", scenario, question }))).json();
    expect(body.fallbackReason).toBe("Unsupported model provider base URL.");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("uses the AI credential pair for TokenRouter without leaking it", async () => {
    vi.stubEnv("AI_API_KEY", "configured-tokenrouter-secret");
    vi.stubEnv("AI_MODEL", "deepseek/deepseek-v3.2");
    vi.stubEnv("OPENAI_API_KEY", "sk-unrelated");
    vi.stubEnv("OPENAI_MODEL", "gpt-4.1-mini");
    vi.stubEnv("BASE_URL", "https://api.tokenrouter.com/v1");
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response("secret provider response", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(request({ mode: "synthetic_fixture", tokenId: "104218", scenario, question }));
    const body = await response.json();
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.tokenrouter.com/v1/responses");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer configured-tokenrouter-secret");
    expect(JSON.parse(String(init.body)).model).toBe("deepseek/deepseek-v3.2");
    expect(body.engineMode).toBe("deterministic_templated_core");
    expect(JSON.stringify(body)).not.toContain("configured-tokenrouter-secret");
    expect(JSON.stringify(body)).not.toContain("secret provider response");
  });
  it("does not mix AI credentials with an unrelated OpenAI model", async () => {
    vi.stubEnv("AI_API_KEY", "tokenrouter-secret");
    vi.stubEnv("AI_MODEL", "");
    vi.stubEnv("OPENAI_MODEL", "gpt-4.1-mini");
    vi.stubEnv("BASE_URL", "https://api.tokenrouter.com/v1");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const body = await (await POST(request({ mode: "synthetic_fixture", tokenId: "104218", scenario, question }))).json();
    expect(body.fallbackReason).toBe("Model ID is not configured for the selected provider.");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("falls back after the total deadline while preserving four completed model calls", async () => {
    await import("@/agent/model");
    vi.useFakeTimers();
    vi.stubEnv("OPENAI_API_KEY", fakeKey);
    vi.stubEnv("OPENAI_MODEL", "gpt-4.1-mini");
    vi.stubEnv("BASE_URL", "");
    let turn = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      turn++;
      const payload = JSON.parse(String(init.body));
      const context = JSON.parse(payload.input[0].content);
      const last = payload.input.at(-1);
      const prior = last.output ? JSON.parse(last.output) : {};
      if (turn === 1) return Response.json(response([call("get_position", context.selector, "call_1")]));
      if (turn === 2) return Response.json(response([call("calculate_risk", { snapshotId: prior.snapshotId }, "call_2")]));
      if (turn === 3) return Response.json(response([call("compare_strategies", { snapshotId: prior.snapshotId, scenarioInput: context.scenario }, "call_3")]));
      if (turn === 4) return Response.json(response([call("run_what_if", { comparisonId: prior.comparisonId, changes: context.authorizedChanges }, "call_4")]));
      return new Promise<Response>(() => {});
    }));
    const pending = POST(request({ mode: "synthetic_fixture", tokenId: "104218", scenario, question }));
    await vi.waitFor(() => expect(turn).toBe(5), { timeout: 5000, interval: 5 });
    await vi.advanceTimersByTimeAsync(30_001);
    const body = await (await pending).json();
    expect(body.engineMode).toBe("deterministic_templated_core");
    expect(body.fallbackReason).toBe("Model request timed out.");
    expect(body.attemptedModelTrace.map((step: { toolName: string }) => step.toolName)).toEqual(["get_position", "calculate_risk", "compare_strategies", "run_what_if"]);
  });
  it("returns the selected tool chain and deterministic what-if values", async () => {
    vi.stubEnv("OPENAI_API_KEY", fakeKey);
    vi.stubEnv("OPENAI_MODEL", "gpt-4.1-mini");
    let turn = 0;
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      turn++;
      expect(_url).toBe("https://api.openai.com/v1/responses");
      expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${fakeKey}`);
      const payload = JSON.parse(String(init.body));
      expect(payload.parallel_tool_calls).toBe(true);
      expect(payload.store).toBe(false);
      expect(payload.tools.map((tool: { name: string }) => tool.name)).toEqual(["get_position", "calculate_risk", "compare_strategies", "run_what_if"]);
      const context = JSON.parse(payload.input[0].content);
      const last = payload.input.at(-1);
      const prior = last.output ? JSON.parse(last.output) : {};
      let output: unknown[];
      if (turn === 1) output = [call("get_position", context.selector, "call_1")];
      else if (turn === 2) output = [call("calculate_risk", { snapshotId: prior.snapshotId }, "call_2"), call("compare_strategies", { snapshotId: prior.snapshotId, scenarioInput: context.scenario }, "call_3")];
      else if (turn === 3) {
        expect(payload.input.filter((item: { type: string }) => item.type === "function_call_output").map((item: { call_id: string }) => item.call_id)).toEqual(["call_1", "call_2", "call_3"]);
        output = [call("run_what_if", { comparisonId: prior.comparisonId, changes: context.authorizedChanges }, "call_4")];
      }
      else output = [{ type: "message", content: [{ type: "output_text", text: "Guaranteed profit 999999999" }] }];
      return Response.json(response(output));
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await POST(request({ mode: "synthetic_fixture", chainId: 8453, tokenId: "104218", scenario, question }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.engineMode).toBe("llm_tool_grounded");
    expect(body.toolTrace.map((step: { toolName: string }) => step.toolName)).toEqual(["get_position", "calculate_risk", "compare_strategies", "run_what_if"]);
    expect(body.toolTrace.map((step: { providerCallId: string }) => step.providerCallId)).toEqual(["call_1", "call_2", "call_3", "call_4"]);
    expect(body.toolTrace.every((step: { selectionSource: string }) => step.selectionSource === "model")).toBe(true);
    expect(body.appliedOverrides.shocksBps).toEqual([-1000]);
    expect(body.appliedOverrides.cost.rebalance.gasQuote).toBe("2");
    const snapshot = await fetchPositionSnapshot({ chainId: 8453, tokenId: "104218", mode: "synthetic_fixture" });
    const expected = evaluateScenarioComparison(snapshot, ScenarioInputSchema.parse({ ...scenario, ...body.appliedOverrides }));
    expect(body.report.results).toEqual(expected.results);
    expect(body.report.breakEven).toEqual(expected.breakEven);
    expect(body.report.toolRunIds).toEqual(body.toolTrace.map((step: { runId: string }) => step.runId));
    expect(body.report.comparisonId).toBe(body.comparisonId);
    expect(JSON.stringify(body)).not.toContain("Guaranteed profit 999999999");
    expect(JSON.stringify(body)).not.toContain(fakeKey);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("preserves completed model calls and reports a provider failure without leaking its body", async () => {
    vi.stubEnv("OPENAI_API_KEY", fakeKey);
    vi.stubEnv("OPENAI_MODEL", "gpt-4.1-mini");
    let turn = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      turn++;
      const context = JSON.parse(JSON.parse(String(init.body)).input[0].content);
      if (turn === 1) return Response.json(response([call("get_position", context.selector, "call_1")]));
      return new Response(`provider body ${fakeKey}`, { status: 503 });
    }));
    const res = await POST(request({ mode: "synthetic_fixture", tokenId: "104218", scenario, question }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.engineMode).toBe("deterministic_templated_core");
    expect(body.fallbackReason).toBe("Model provider returned HTTP 503.");
    expect(body.attemptedModelTrace.map((step: { toolName: string }) => step.toolName)).toEqual(["get_position"]);
    expect(body.toolTrace.every((step: { selectionSource: string }) => step.selectionSource === "deterministic")).toBe(true);
    expect(JSON.stringify(body)).not.toContain(fakeKey);
    expect(JSON.stringify(body)).not.toContain("provider body");
  });

  it("falls back when OpenAI requests an invalid tool schema after a valid call", async () => {
    vi.stubEnv("OPENAI_API_KEY", fakeKey);
    vi.stubEnv("OPENAI_MODEL", "gpt-4.1-mini");
    vi.stubEnv("BASE_URL", "");
    let turn = 0;
    let selectedSnapshotId = "";
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      turn++;
      const payload = JSON.parse(String(init.body));
      const context = JSON.parse(payload.input[0].content);
      if (turn === 1) return Response.json(response([call("get_position", context.selector, "call_1")]));
      const last = payload.input.at(-1);
      expect(last.type).toBe("function_call_output");
      const data = JSON.parse(last.output);
      if (turn === 2) { expect(last.call_id).toBe("call_1"); selectedSnapshotId = data.snapshotId; }
      else { expect(last.call_id).toBe("call_2"); expect(data.error).toBe("INVALID_TOOL_ARGUMENTS"); }
      return Response.json(response([call("calculate_risk", { snapshotId: selectedSnapshotId, injected: true }, `call_${turn}`)]));
    }));
    const res = await POST(request({ mode: "synthetic_fixture", tokenId: "104218", scenario, question }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.engineMode).toBe("deterministic_templated_core");
    expect(body.attemptedModelTrace.map((step: { toolName: string }) => step.toolName)).toEqual(["get_position"]);
    expect(body.toolTrace.every((step: { selectionSource: string }) => step.selectionSource === "deterministic")).toBe(true);
    expect(body.fallbackReason).toContain("validation");
    expect(JSON.stringify(body)).not.toContain(fakeKey);
  });

  it("preserves unknown fees and returns no invented all-in results in fallback", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const res = await POST(request({ mode: "synthetic_fixture", tokenId: "112055", scenario: { ...scenario, rebalanceTickUpper: -193800 } }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.engineMode).toBe("deterministic_templated_core");
    expect(body.report.status).toBe("INSUFFICIENT_DATA");
    expect(body.report.initialAccruedFeesQuote).toBeNull();
    expect(body.report.results).toEqual([]);
    expect(body.report.breakEven).toEqual([]);
  });

  it("rejects oversized requests and unknown override fields before calling the provider", async () => {
    vi.stubEnv("OPENAI_API_KEY", fakeKey);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const oversized = await POST(request({ mode: "synthetic_fixture", scenario, question: "a".repeat(33000) }));
    expect(oversized.status).toBe(413);
    const invalid = await POST(request({ mode: "synthetic_fixture", scenario, overrides: { unrelated: 1 } }));
    expect(invalid.status).toBe(400);
    const invalidNumber = await POST(request({ mode: "synthetic_fixture", scenario, question: "What if gas is $1,200 and the horizon is 14 days?" }));
    expect(invalidNumber.status).toBe(400);
    expect((await invalidNumber.json()).error).toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining("plain decimal") });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
