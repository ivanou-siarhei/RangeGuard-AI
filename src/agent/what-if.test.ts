import { describe, expect, it } from "vitest";
import { fetchPositionSnapshot } from "@/adapter";
import { ScenarioInputSchema } from "@/core/types";
import { parseWhatIfOverridesFromQuestion, runDeterministicAgent } from "./index";

const scenario = ScenarioInputSchema.parse({
  horizonDays: 7, shocksBps: [0], rebalanceTickLower: -196200, rebalanceTickUpper: -194000,
  feeYieldBpsPerDay: "5", cost: {
    rebalance: { gasQuote: "1", swapQuote: "2", otherQuote: "3", source: "user_assumption" },
    exit: { gasQuote: "4", swapQuote: "0", otherQuote: "0", source: "user_assumption" },
  },
});

describe("what-if input parsing", () => {
  it("keeps fractional horizons and fee-yield precision", () => {
    const changes = parseWhatIfOverridesFromQuestion("What if yield is 8.56789 bps/day over 10.5 days?", scenario);
    expect(changes.horizonDays).toBe(10.5);
    expect(changes.feeYieldBpsPerDay).toBe("8.56789");
  });
  it("preserves horizon and fee yield when a price shock is also requested", async () => {
    const snapshot = await fetchPositionSnapshot({ chainId: 8453, tokenId: "104218", mode: "synthetic_fixture" });
    const result = await runDeterministicAgent({ snapshot, scenario, question: "What if yield is 8.5 bps/day over 14 days with a -10% shock?" });
    expect(result.appliedOverrides).toMatchObject({ horizonDays: 14, feeYieldBpsPerDay: "8.5", shocksBps: [-1000] });
    expect(result.narrative).toContain("horizon = 14d");
    expect(result.narrative).toContain("8.5 bps/day");
  });
  it("rejects out-of-range question horizons rather than silently ignoring them", () => {
    expect(() => parseWhatIfOverridesFromQuestion("What if yield is 8 bps/day over 500 days?", scenario)).toThrow("horizon must");
    expect(() => parseWhatIfOverridesFromQuestion("What if there is a 100 bps shock?", scenario)).toThrow("shock in bps");
  });
  it("treats a stated total rebalance cost as a total, not gas plus previous costs", () => {
    const changes = parseWhatIfOverridesFromQuestion("What if total rebalance cost is $25?", scenario);
    expect(changes.cost?.rebalance).toEqual({ gasQuote: "0", swapQuote: "0", otherQuote: "25", source: "user_assumption" });
    expect(changes.cost?.exit).toEqual(scenario.cost.exit);
  });
  it("changes exit cost without modifying rebalance cost", () => {
    const changes = parseWhatIfOverridesFromQuestion("What if exit cost is $7?", scenario);
    expect(changes.cost?.exit).toEqual({ gasQuote: "0", swapQuote: "0", otherQuote: "7", source: "user_assumption" });
    expect(changes.cost?.rebalance).toEqual(scenario.cost.rebalance);
  });
  it("changes a stated gas cost while retaining the other cost components", () => {
    const changes = parseWhatIfOverridesFromQuestion("What if rebalance gas cost is $15?", scenario);
    expect(changes.cost?.rebalance).toEqual({ ...scenario.cost.rebalance, gasQuote: "15" });
    expect(changes.cost?.exit).toEqual(scenario.cost.exit);
  });
  it("changes a stated swap cost without treating it as the total", () => {
    const changes = parseWhatIfOverridesFromQuestion("What if rebalance swap cost is $15?", scenario);
    expect(changes.cost?.rebalance).toEqual({ ...scenario.cost.rebalance, swapQuote: "15" });
    expect(changes.cost?.exit).toEqual(scenario.cost.exit);
  });
  it("keeps the other strategy's costs when zero cost is requested for only one strategy", () => {
    const rebalance = parseWhatIfOverridesFromQuestion("What if zero cost for rebalance?", scenario);
    expect(rebalance.cost?.rebalance).toEqual({ gasQuote: "0", swapQuote: "0", otherQuote: "0", source: "zero_baseline" });
    expect(rebalance.cost?.exit).toEqual(scenario.cost.exit);
    const exit = parseWhatIfOverridesFromQuestion("What if zero exit cost?", scenario);
    expect(exit.cost?.exit).toEqual({ gasQuote: "0", swapQuote: "0", otherQuote: "0", source: "zero_baseline" });
    expect(exit.cost?.rebalance).toEqual(scenario.cost.rebalance);
  });
  it("keeps the existing all-strategy zero-cost baseline", () => {
    const changes = parseWhatIfOverridesFromQuestion("What if zero cost baseline (0 gas and 0 swap cost)?", scenario);
    expect(changes.cost?.rebalance.source).toBe("zero_baseline");
    expect(changes.cost?.exit.source).toBe("zero_baseline");
  });
  it("sets only gas to zero for a free-gas request", () => {
    for (const question of ["What if free gas?", "What if gas is free?"]) {
      const changes = parseWhatIfOverridesFromQuestion(question, scenario);
      expect(changes.cost?.rebalance).toEqual({ ...scenario.cost.rebalance, gasQuote: "0" });
      expect(changes.cost?.exit).toEqual(scenario.cost.exit);
    }
  });
  it("does not reinterpret unsupported numeric forms as different positive values", () => {
    expect(() => parseWhatIfOverridesFromQuestion("What if gas is $1,200 and the horizon is 14 days?", scenario)).toThrow("plain decimal");
    expect(() => parseWhatIfOverridesFromQuestion("What if yield is -10 bps/day?", scenario)).toThrow("plain decimal");
    expect(() => parseWhatIfOverridesFromQuestion("What if yield is 1e4 bps/day?", scenario)).toThrow("plain decimal");
    expect(() => parseWhatIfOverridesFromQuestion("What if the horizon is 1e4 days?", scenario)).toThrow("plain decimal");
    expect(() => parseWhatIfOverridesFromQuestion("What if APR is -10% apr?", scenario)).toThrow("plain decimal");
  });
  it("respects a shock's explicit sign and retains symmetric unsigned shocks", () => {
    expect(parseWhatIfOverridesFromQuestion("What if there is a -10% shock?", scenario).shocksBps).toEqual([-1000]);
    expect(parseWhatIfOverridesFromQuestion("What if there is a +10% shock?", scenario).shocksBps).toEqual([1000]);
    expect(parseWhatIfOverridesFromQuestion("What if there is a 10% shock?", scenario).shocksBps).toEqual([-1000, 0, 1000]);
  });
  it("explains when a what-if question did not change any assumptions", async () => {
    const snapshot = await fetchPositionSnapshot({ chainId: 8453, tokenId: "104218", mode: "synthetic_fixture" });
    const result = await runDeterministicAgent({ snapshot, scenario, question: "What if exchange volume doubles?" });
    expect(result.appliedOverrides).toEqual({});
    expect(result.narrative).toContain("No changes were applied");
    expect(result.toolTrace.map(step => step.toolName)).toEqual(["get_position", "calculate_risk", "compare_strategies"]);
  });
  it("uses the requested total in the deterministic strategy report", async () => {
    const snapshot = await fetchPositionSnapshot({ chainId: 8453, tokenId: "104218", mode: "synthetic_fixture" });
    const result = await runDeterministicAgent({ snapshot, scenario, question: "What if rebalance cost is $25?" });
    const rebalance = result.report.results.find(row => row.strategy === "REBALANCE");
    expect(Number(rebalance?.immediateCostQuote)).toBe(25);
    expect(result.toolTrace.at(-1)?.toolName).toBe("run_what_if");
    expect(result.narrative).toContain("the individual cost components are unknown");
  });
});
