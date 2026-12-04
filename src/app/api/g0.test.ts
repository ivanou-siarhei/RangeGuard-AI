import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as scenarios } from "./scenarios/route";
import { POST as agent } from "./agent/analyze/route";
import { GET as position } from "./position/route";
import { GET as health } from "./health/route";

const cost = { gasQuote: "1", swapQuote: "0", otherQuote: "0", source: "user_assumption" };
const scenario = { horizonDays: 7, shocksBps: [0], rebalanceTickLower: -196200, rebalanceTickUpper: -194000, feeYieldBpsPerDay: "5", cost: { rebalance: cost, exit: cost } };
const post = (body: unknown) => new NextRequest("http://localhost/api/scenarios", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("G0 API mode and error handling", () => {
  it("does not claim the model is unavailable without checking it", async () => {
    expect((await (await health()).json()).ai).toBe("availability not checked");
  });
  for (const handler of [scenarios, agent]) {
    it("rejects a live request hidden by a synthetic snapshot", async () => {
      const response = await handler(post({ mode: "verified_live", snapshot: { mode: "synthetic_fixture", tokenId: "104218", chainId: 8453 }, scenario }));
      expect(response.status).toBe(400);
      expect((await response.json()).error).toMatchObject({ code: "INVALID_INPUT", correlationId: expect.any(String) });
    });
    it("does not silently re-read live data for scenario analysis", async () => {
      const response = await handler(post({ mode: "verified_live", tokenId: "3261515", scenario }));
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("INVALID_INPUT");
    });
    it("rejects invalid inputs and never presents an assumed quote as live", async () => {
      const response = await handler(post({ mode: "synthetic_fixture", scenario: { ...scenario, cost: { ...scenario.cost, rebalance: { ...cost, source: "live_quote" } } } }));
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("INVALID_INPUT");
    });
    it("returns conditional fixture scenarios without a transaction payload", async () => {
      const response = await handler(post({ mode: "synthetic_fixture", tokenId: "104218", scenario }));
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body.report.status).toBe("CONDITIONAL");
      expect(JSON.stringify(body)).not.toMatch(/unsignedPreview|calldataHexPreview|unsignedTransactionForHumanReview/);
    });
    it("requires explicit principal-only selection for unknown fees", async () => {
      const params = { ...scenario, rebalanceTickLower: -196200, rebalanceTickUpper: -193800 };
      const blocked = await handler(post({ mode: "synthetic_fixture", tokenId: "112055", scenario: params }));
      const blockedBody = await blocked.json();
      expect(blocked.status).toBe(200);
      expect(blockedBody.report.initialTotalWealthQuote).toBeNull();
      expect(blockedBody.report.results).toHaveLength(0);
      const illustration = await handler(post({ mode: "synthetic_fixture", tokenId: "112055", scenario: { ...params, feeTreatment: "principal_only" } }));
      const illustrationBody = await illustration.json();
      expect(illustration.status).toBe(200);
      expect(illustrationBody.report.results).toHaveLength(3);
      expect(illustrationBody.report.results[0].warnings.join(" ")).toContain("Principal-only");
    });
    it("recalculates the conditional coefficients when k changes", async () => {
      const first = await handler(post({ mode: "synthetic_fixture", tokenId: "104218", scenario: { ...scenario, relativeFeeEfficiency: "1" } }));
      const second = await handler(post({ mode: "synthetic_fixture", tokenId: "104218", scenario: { ...scenario, relativeFeeEfficiency: "2" } }));
      const a = await first.json(), b = await second.json();
      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(a.report.breakEven).toHaveLength(1);
      expect(a.report.breakEven[0].bTermPerBpsDay).not.toBe(b.report.breakEven[0].bTermPerBpsDay);
      expect(a.report.scenarioId).not.toBe(b.report.scenarioId);
    });
  }
  it("does not silently change an invalid mode into a fixture", async () => {
    const response = await position(new NextRequest("http://localhost/api/position?mode=fixture"));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_INPUT");
  });
});
