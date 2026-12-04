import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { DEMO_FIXTURES } from "@/adapter/fixtures";
import { BreakEvenHeroChart } from "@/components/BreakEvenHeroChart";
import { parseWhatIfOverridesFromQuestion, runRangeGuardAgent } from "@/agent";
import { BREAK_EVEN_QUOTE_TOLERANCE, evaluateScenarioComparison, solveBreakEvenForShock } from "./math";
import { ScenarioInput, ScenarioInputSchema } from "./types";

const rebalance = { gasQuote: "1.2", swapQuote: "8.5", otherQuote: "0", source: "user_assumption" as const };
const exit = { gasQuote: "0.8", swapQuote: "0", otherQuote: "0", source: "user_assumption" as const };
const input: ScenarioInput = { horizonDays: 7, shocksBps: [0], rebalanceTickLower: -196200, rebalanceTickUpper: -194000, feeYieldBpsPerDay: "5", relativeFeeEfficiency: "2", feeTreatment: "include_known", cost: { rebalance, exit } };
const solve = (a: string, b: string) => solveBreakEvenForShock(0, new Decimal(a), new Decimal(b));

describe("G3 conditional break-even", () => {
  it.each([
    ["0", "0", "TIE", true],
    ["2", "0", "ALWAYS", false],
    ["-2", "0", "NEVER", false],
    ["0", "2", "ALWAYS", true],
    ["0", "-2", "NEVER", true],
    ["2", "2", "ALWAYS", false],
    ["-2", "-2", "NEVER", false],
    ["-10", "2", "ABOVE_THRESHOLD", true],
    ["10", "-2", "BELOW_THRESHOLD", true],
    ["0.0000000000001", "0.0000000000000000001", "TIE", true],
    ["1", "-0.0000000000000000001", "ALWAYS", false],
    ["-1", "0.0000000000000000001", "NEVER", false],
  ] as const)("classifies A=%s, B=%s", (a, b, expected, boundaryTie) => {
    const answer = solve(a, b);
    expect(answer.case).toBe(expected);
    expect(answer.boundaryIsTie).toBe(boundaryTie);
    if (expected === "ABOVE_THRESHOLD" || expected === "BELOW_THRESHOLD") {
      expect(answer.requiredYieldBpsPerDay).toBe("5");
      expect(answer.requiredAprPct).toBe("18.25");
      expect(new Decimal(answer.deltaAtBreakEvenQuote!).abs().lte(BREAK_EVEN_QUOTE_TOLERANCE)).toBe(true);
    } else {
      expect(answer.requiredYieldBpsPerDay).toBeNull();
      expect(answer.requiredAprPct).toBeNull();
      expect(answer.deltaAtBreakEvenQuote).toBeNull();
    }
  });
  it("handles near-zero nonzero coefficients outside tolerance without a negative or invented threshold", () => {
    const answer = solve("-1", "0.00000000000000001");
    expect(answer.case).toBe("ABOVE_THRESHOLD");
    expect(new Decimal(answer.requiredYieldBpsPerDay!).gt(0)).toBe(true);
    expect(new Decimal(answer.aTermQuote).add(new Decimal(answer.requiredYieldBpsPerDay!).mul(answer.bTermPerBpsDay)).abs().lte(BREAK_EVEN_QUOTE_TOLERANCE)).toBe(true);
    expect(solve("0", "0.000000000000000001").case).toBe("TIE");
    expect(solve("0", "0.0000000000000000011").case).toBe("ALWAYS");
    const tinyThreshold = solve("-0.000000000002", "100000000000000000000");
    expect(tinyThreshold.case).toBe("ABOVE_THRESHOLD");
    expect(new Decimal(tinyThreshold.requiredYieldBpsPerDay!).gt(0)).toBe(true);
    expect(new Decimal(tinyThreshold.aTermQuote).add(new Decimal(tinyThreshold.requiredYieldBpsPerDay!).mul(tinyThreshold.bTermPerBpsDay)).abs().lte(BREAK_EVEN_QUOTE_TOLERANCE)).toBe(true);
  });
  it("recomputes an actual threshold and changes winner on either side", () => {
    const report = evaluateScenarioComparison(DEMO_FIXTURES[0], input);
    const entry = report.breakEven[0];
    expect(entry.case).toBe("ABOVE_THRESHOLD");
    const threshold = new Decimal(entry.requiredYieldBpsPerDay!);
    const delta = (y: Decimal) => {
      const next = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...input, feeYieldBpsPerDay: y.toFixed() });
      const hold = next.results.find(r => r.strategy === "HOLD")!;
      const reb = next.results.find(r => r.strategy === "REBALANCE")!;
      return new Decimal(reb.terminalNetWealthQuote).sub(hold.terminalNetWealthQuote);
    };
    expect(delta(threshold).abs().lte("0.000001")).toBe(true);
    expect(delta(threshold.mul("0.9")).lt(0)).toBe(true);
    expect(delta(threshold.mul("1.1")).gt(0)).toBe(true);
    expect(new Decimal(entry.aTermQuote).add(threshold.mul(entry.bTermPerBpsDay)).abs().lte(BREAK_EVEN_QUOTE_TOLERANCE)).toBe(true);
  });
  it("recomputes a BELOW_THRESHOLD scenario and reverses the winner", () => {
    const candidates = [-197200, -196800, -195800, -195400, -194800].flatMap(lower =>
      [-2000, -1000, 1000, 2000].map(shock => ({ ...input, shocksBps: [shock], relativeFeeEfficiency: "0.01", rebalanceTickLower: lower, rebalanceTickUpper: lower + 2200 }))
    );
    const chosen = candidates.find(candidate => evaluateScenarioComparison(DEMO_FIXTURES[0], candidate).breakEven[0].case === "BELOW_THRESHOLD");
    expect(chosen).toBeDefined();
    const report = evaluateScenarioComparison(DEMO_FIXTURES[0], chosen!);
    const threshold = new Decimal(report.breakEven[0].requiredYieldBpsPerDay!);
    const delta = (yieldBps: Decimal) => {
      const next = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...chosen!, feeYieldBpsPerDay: yieldBps.toFixed() });
      return new Decimal(next.results.find(x => x.strategy === "REBALANCE")!.terminalNetWealthQuote).sub(next.results.find(x => x.strategy === "HOLD")!.terminalNetWealthQuote);
    };
    expect(delta(threshold).abs().lte("0.000001")).toBe(true);
    expect(delta(threshold.mul("0.9")).gt(0)).toBe(true);
    expect(delta(threshold.mul("1.1")).lt(0)).toBe(true);
  });
  it("recalculates k, fee hypothesis, horizon and shocks without changing the snapshot", () => {
    const base = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...input, relativeFeeEfficiency: "1" });
    const k2 = evaluateScenarioComparison(DEMO_FIXTURES[0], input);
    const holdFee = (r: typeof base) => new Decimal(r.results.find(x => x.strategy === "HOLD")!.futureFeesQuote);
    const rebFee = (r: typeof base) => new Decimal(r.results.find(x => x.strategy === "REBALANCE")!.futureFeesQuote);
    expect(holdFee(k2).eq(holdFee(base))).toBe(true);
    expect(rebFee(k2).sub(rebFee(base).mul(2)).abs().lte("0.000001")).toBe(true);
    expect(base.scenarioId).not.toBe(k2.scenarioId);
    expect(base.breakEven[0].bTermPerBpsDay).not.toBe(k2.breakEven[0].bTermPerBpsDay);
    const changed = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...input, horizonDays: 14, feeYieldBpsPerDay: "8", shocksBps: [-500, 0, 500] });
    expect(changed.snapshotId).toBe(base.snapshotId);
    expect(changed.scenarioId).not.toBe(k2.scenarioId);
    expect(changed.breakEven.map(x => x.shockBps)).toEqual([-500, 0, 500]);
    expect(changed.results).toHaveLength(9);
    expect(changed.results.find(x => x.strategy === "REBALANCE" && x.shockBps === 0)!.futureFeesQuote).not.toBe(k2.results.find(x => x.strategy === "REBALANCE")!.futureFeesQuote);
    expect(changed.results[0].assumptions.join(" ")).toContain("k=2");
  });
  it("validates k and defaults it to one without width inference", () => {
    expect(ScenarioInputSchema.parse({ ...input, relativeFeeEfficiency: undefined }).relativeFeeEfficiency).toBe("1");
    for (const k of ["0", "-1", "-0.5", "abc"]) expect(ScenarioInputSchema.safeParse({ ...input, relativeFeeEfficiency: k }).success).toBe(false);
    expect(ScenarioInputSchema.safeParse({ ...input, shocksBps: [0, 0] }).success).toBe(false);
    expect(ScenarioInputSchema.safeParse({ ...input, relativeFeeEfficiency: "0.00000001" }).success).toBe(true);
    const defaultK = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...input, relativeFeeEfficiency: undefined });
    const explicitK = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...input, relativeFeeEfficiency: "1" });
    expect(defaultK).toEqual(explicitK);
  });
  it("preserves unknown fees and requires explicit principal-only choice", () => {
    const missing = DEMO_FIXTURES[2];
    const params = { ...input, rebalanceTickLower: -196200, rebalanceTickUpper: -193800 };
    const blocked = evaluateScenarioComparison(missing, params);
    expect(blocked.status).toBe("INSUFFICIENT_DATA");
    expect(blocked.breakEven).toHaveLength(0);
    const principalOnly = evaluateScenarioComparison(missing, { ...params, feeTreatment: "principal_only" });
    expect(principalOnly.status).toBe("INSUFFICIENT_DATA");
    expect(principalOnly.initialTotalWealthQuote).toBeNull();
    expect(principalOnly.breakEven).toHaveLength(1);
    expect(principalOnly.recommendation).toContain("not an all-in verdict");
  });
  it("plots only finite thresholds and never connects undefined cases", () => {
    const report = evaluateScenarioComparison(DEMO_FIXTURES[0], input);
    report.breakEven = [
      { ...solve("-10", "2"), shockBps: -1000 },
      { ...solve("0", "0"), shockBps: 0 },
      { ...solve("10", "-2"), shockBps: 1000 },
      { ...solve("10", "1"), shockBps: 2000 },
      { ...solve("-10", "-1"), shockBps: 3000 },
    ];
    const html = renderToStaticMarkup(React.createElement(BreakEvenHeroChart, { report, assumedYieldBpsPerDay: "5", relativeFeeEfficiency: "2", horizonDays: 7 }));
    expect((html.match(/data-testid="threshold-point"/g) ?? []).length).toBe(2);
    expect(html).not.toContain("<polyline");
    expect(html).not.toContain("<path");
    expect(html).toContain("TIE");
    expect(html).toContain("No finite threshold");
    expect(html).toContain("simple APR");
    expect(html).not.toContain("APY");
  });
  it("does not plot finite thresholds that exceed the chart scale", () => {
    const report = evaluateScenarioComparison(DEMO_FIXTURES[0], input);
    report.breakEven = [solve("-1", "0.00000000000000001")];
    const html = renderToStaticMarkup(React.createElement(BreakEvenHeroChart, { report, assumedYieldBpsPerDay: "5", relativeFeeEfficiency: "2", horizonDays: 7 }));
    expect(html).not.toContain('data-testid="threshold-point"');
    expect(html).toContain("outside chart scale");
  });
  it("exposes deterministic k what-if changes and tool-derived thresholds", async () => {
    expect(parseWhatIfOverridesFromQuestion("What if k = 2.5?", input).relativeFeeEfficiency).toBe("2.5");
    const analysis = await runRangeGuardAgent({ snapshot: DEMO_FIXTURES[0], scenario: input, question: "What if k = 2.5?" });
    expect(analysis.engineMode).toBe("deterministic_templated_core");
    expect(analysis.appliedOverrides.relativeFeeEfficiency).toBe("2.5");
    expect(analysis.report.breakEven).toHaveLength(1);
    expect(analysis.narrative).toContain("Conditional sensitivity");
  });
});
