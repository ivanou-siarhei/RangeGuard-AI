import { afterEach, describe, expect, it, vi } from "vitest";
import { createModelProvider } from "./model";

const request = { input: [{ role: "user", content: "synthetic test" }], maxOutputTokens: 100, signal: new AbortController().signal };
afterEach(() => vi.unstubAllGlobals());

describe("model provider routing", () => {
  it.each([
    ["sk-test-fake", "gpt-4.1-mini", "https://api.openai.com/v1/responses", false],
    ["sk-or-test-fake", "google/gemini-test:free", "https://openrouter.ai/api/v1/responses", false],
    ["gsk_test_fake", "openai/gpt-oss-120b", "https://api.groq.com/openai/v1/responses", true],
  ])("routes a configured key only to its provider", async (key, model, url, isGroq) => {
    const fetchMock = vi.fn(async () => Response.json({ status: "completed", output: [], usage: { input_tokens: 1, output_tokens: 1 } }));
    vi.stubGlobal("fetch", fetchMock);
    await createModelProvider(key, model)(request);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe(url);
    expect(init.redirect).toBe("error");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${key}`);
    const payload = JSON.parse(String(init.body));
    expect(payload.model).toBe(model);
    expect(payload.max_output_tokens).toBe(100);
    if (isGroq) expect(payload).not.toHaveProperty("store");
    else expect(payload.store).toBe(false);
    expect(payload.parallel_tool_calls).toBe(false);
  });

  it("routes an explicitly configured TokenRouter key only to the fixed endpoint", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    await createModelProvider("sk-test-fake", "deepseek/model-free", "https://api.tokenrouter.com/v1")(request);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.tokenrouter.com/v1/responses");
    await expect(createModelProvider("sk-test-fake", "deepseek/model-free", "https://other.invalid/v1")(request)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([
    ["sk-or-test-fake", "gpt-4.1-mini"],
    ["sk-test-fake", "google/gemini-test:free"],
    ["gsk_test_fake", "https://example.com/model"],
    ["unrecognized-test-key", "gpt-4.1-mini"],
  ])("rejects mismatched or unsupported key and model combinations without a request", async (key, model) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(createModelProvider(key, model)(request)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
