import { describe, expect, it } from "vitest";
import { config } from "dotenv";

const live = process.env.RANGEGUARD_TOKENROUTER_STAGES === "1";
describe.skipIf(!live)("TokenRouter Responses stages (opt-in, free model only)", () => {
  it("performs a simple response, function call, and continuation", async () => {
    config({ path: [".env.local", ".env"], quiet: true });
    const key = process.env.AI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim();
    const model = process.env.AI_API_KEY?.trim() ? process.env.AI_MODEL?.trim() : process.env.OPENAI_MODEL?.trim();
    const gateway = (process.env.OPENAI_BASE_URL?.trim() || process.env.BASE_URL?.trim())?.replace(/\/$/, "");
    if (!key || model !== "deepseek/deepseek-v4.1-flash-1017-free" || gateway !== "https://api.tokenrouter.com/v1") throw new Error("Expected configured TokenRouter gateway, key and catalogued free model.");
    const tool = { type: "function", name: "get_test_value", description: "Return the test value.", strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false } };
    async function send(stage: string, input: unknown[], useTools: boolean) {
      const start = performance.now();
      const res = await fetch("https://api.tokenrouter.com/v1/responses", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ model, input, max_output_tokens: 300, store: false, ...(useTools ? { tools: [tool], tool_choice: "auto", parallel_tool_calls: false } : {}) }), redirect: "error", signal: AbortSignal.timeout(60000) });
      console.info(JSON.stringify({ event: "tokenrouter_stage", stage, httpStatus: res.status, durationMs: Math.round(performance.now() - start) }));
      expect(res.status).toBe(200);
      return await res.json();
    }
    const simple = await send("simple", [{ role: "user", content: "Reply OK." }], false);
    expect(simple.status).toBe("completed");
    const input: unknown[] = [{ role: "user", content: "Call get_test_value, then report its result." }];
    const requested = await send("function_call", input, true);
    expect(requested.status).toBe("completed");
    const call = requested.output.find((item: { type?: string }) => item.type === "function_call");
    expect(call?.name).toBe("get_test_value");
    expect(call?.call_id).toEqual(expect.any(String));
    expect(JSON.parse(call.arguments)).toEqual({});
    input.push(...requested.output, { type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ value: "test-value" }) });
    const continuation = await send("continuation", input, true);
    expect(continuation.status).toBe("completed");
    expect(continuation.output.some((item: { type?: string }) => item.type === "message")).toBe(true);
  }, 190_000);
});
