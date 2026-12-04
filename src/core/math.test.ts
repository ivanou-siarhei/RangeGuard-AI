import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import {
  calculatePositionRisk,
  canonicalPriceToSqrtPriceX96,
  computeLinearPathPhi,
  evaluateScenarioComparison,
  getPrincipalAmountsRaw,
  getSqrtRatioAtTick,
  normalizePairPrice,
  solveBreakEvenForShock,
  validateSnapshotConstraints,
  ZERO_ADDRESS,
} from "./math";
import { DEMO_FIXTURES } from "@/adapter";
import { PositionSnapshot, ScenarioInput } from "./types";

const BASE_SCENARIO: ScenarioInput = {
  horizonDays: 7,
  shocksBps: [-1000, 0, 1000],
  rebalanceTickLower: -196200,
  rebalanceTickUpper: -194000,
  feeYieldBpsPerDay: "0",
  cost: {
    rebalance: {
      gasQuote: "1.20",
      swapQuote: "8.50",
      otherQuote: "0",
      source: "user_assumption",
    },
    exit: {
      gasQuote: "0.80",
      swapQuote: "0",
      otherQuote: "0",
      source: "user_assumption",
    },
  },
};

describe("RangeGuard AI v0.2 — 10 Core Mathematical & Economic Invariants", () => {
  // Invariant 1: Boundary prices exactly at tick lower and upper; one-sided amounts; no negative amounts.
  it("1. Boundary prices exactly at tickLower and tickUpper yield strictly one-sided non-negative amounts", () => {
    const tickLower = -196200;
    const tickUpper = -194000;
    const liquidity = "18500000000000000";

    const sqrtAtLower = getSqrtRatioAtTick(tickLower);
    const sqrtAtUpper = getSqrtRatioAtTick(tickUpper);

    const atLower = getPrincipalAmountsRaw(
      sqrtAtLower,
      tickLower,
      tickUpper,
      liquidity
    );
    expect(atLower.amount0Raw > BigInt(0)).toBe(true);
    expect(atLower.amount1Raw).toBe(BigInt(0));

    const atUpper = getPrincipalAmountsRaw(
      sqrtAtUpper,
      tickLower,
      tickUpper,
      liquidity
    );
    expect(atUpper.amount0Raw).toBe(BigInt(0));
    expect(atUpper.amount1Raw > BigInt(0)).toBe(true);

    const belowLower = getPrincipalAmountsRaw(
      getSqrtRatioAtTick(tickLower - 500),
      tickLower,
      tickUpper,
      liquidity
    );
    expect(belowLower.amount0Raw).toBe(atLower.amount0Raw);
    expect(belowLower.amount1Raw).toBe(BigInt(0));

    const aboveUpper = getPrincipalAmountsRaw(
      getSqrtRatioAtTick(tickUpper + 500),
      tickLower,
      tickUpper,
      liquidity
    );
    expect(aboveUpper.amount0Raw).toBe(BigInt(0));
    expect(aboveUpper.amount1Raw).toBe(atUpper.amount1Raw);
  });

  // Invariant 2: Reversed token order and decimals normalize to the same canonical quote price P.
  it("2. Reversed token order and decimals normalize to the same canonical quote-per-base price", () => {
    const weth = {
      address: "0x4200000000000000000000000000000000000006" as const,
      symbol: "WETH",
      decimals: 18,
    };
    const usdc = {
      address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const,
      symbol: "USDC",
      decimals: 6,
    };

    const targetPriceUsdcPerWeth = new Decimal("3343.125");
    // Case A: token0 = WETH (18), token1 = USDC (6) -> canonicalP = 3343.125
    const sqrtNormal = canonicalPriceToSqrtPriceX96(
      targetPriceUsdcPerWeth,
      weth.decimals,
      usdc.decimals
    );
    const normA = normalizePairPrice(sqrtNormal, weth, usdc);

    // Case B: token0 = USDC (6), token1 = WETH (18) -> canonicalP = 1 / 3343.125
    const invPriceWethPerUsdc = new Decimal(1).div(targetPriceUsdcPerWeth);
    const sqrtReversed = canonicalPriceToSqrtPriceX96(
      invPriceWethPerUsdc,
      usdc.decimals,
      weth.decimals
    );
    const normB = normalizePairPrice(sqrtReversed, usdc, weth);

    expect(normA.isToken1Quote).toBe(true);
    expect(normB.isToken1Quote).toBe(false);
    expect(
      normA.quotePerBaseP.sub(normB.quotePerBaseP).abs().lt("0.0001")
    ).toBe(true);
  });

  // Invariant 3: Amounts match SDK or reference output within documented rounding.
  it("3. Principal amounts match Uniswap v4 SqrtPriceMath reference within documented rounding", () => {
    const fixture = DEMO_FIXTURES[0];
    const computed = getPrincipalAmountsRaw(
      fixture.sqrtPriceX96,
      fixture.tickLower,
      fixture.tickUpper,
      fixture.liquidityRaw
    );

    expect(computed.amount0Raw.toString()).toBe(fixture.principal0Raw);
    expect(computed.amount1Raw.toString()).toBe(fixture.principal1Raw);
    // Verify human amounts are reasonable (~0.977 WETH and ~3097 USDC at tick -195120)
    expect(Number(computed.amount0Raw) / 1e18).toBeGreaterThan(0.5);
    expect(Number(computed.amount1Raw) / 1e6).toBeGreaterThan(1500);
  });

  // Invariant 4: Unavailable fees (null) stay distinct from known zero.
  it("4. Unavailable fees (null) remain strictly null and distinct from known zero", () => {
    const knownZeroFixture: PositionSnapshot = {
      ...DEMO_FIXTURES[0],
      uncollectedFees0Raw: "0",
      uncollectedFees1Raw: "0",
    };
    const unavailableFixture: PositionSnapshot = {
      ...DEMO_FIXTURES[2],
      uncollectedFees0Raw: null,
      uncollectedFees1Raw: null,
    };

    const reportZero = evaluateScenarioComparison(
      knownZeroFixture,
      BASE_SCENARIO
    );
    const reportNull = evaluateScenarioComparison(
      unavailableFixture,
      { ...BASE_SCENARIO, rebalanceTickLower: -196200, rebalanceTickUpper: -193800 }
    );

    expect(reportZero.initialAccruedFeesQuote).toBe("0");
    expect(reportZero.status).toBe("CONDITIONAL");

    expect(reportNull.initialAccruedFeesQuote).toBeNull();
    expect(reportNull.status).toBe("INSUFFICIENT_DATA");
    expect(reportNull.unresolvedData.length).toBeGreaterThan(0);

    expect(reportNull.results).toHaveLength(0);
    expect(reportNull.initialTotalWealthQuote).toBeNull();
    const principalOnly = evaluateScenarioComparison(unavailableFixture, {
      ...BASE_SCENARIO, rebalanceTickLower: -196200, rebalanceTickUpper: -193800, feeTreatment: "principal_only",
    });
    const holdNull = principalOnly.results.find(
      (r) => r.strategy === "HOLD" && r.shockBps === 0
    )!;
    expect(holdNull.uncollectedFeeClaim0).toBeNull();
    expect(holdNull.uncollectedFeeClaim1).toBeNull();
  });

  // Invariant 5: No double counting of fees or costs.
  it("5. No double counting of accrued fees or immediate costs across strategies", () => {
    const snapshot = DEMO_FIXTURES[0];
    const zeroCostScenario: ScenarioInput = {
      ...BASE_SCENARIO,
      shocksBps: [0],
      feeYieldBpsPerDay: "0",
      cost: {
        rebalance: {
          gasQuote: "0",
          swapQuote: "0",
          otherQuote: "0",
          source: "zero_baseline",
        },
        exit: {
          gasQuote: "0",
          swapQuote: "0",
          otherQuote: "0",
          source: "zero_baseline",
        },
      },
    };

    const reportZeroCost = evaluateScenarioComparison(
      snapshot,
      zeroCostScenario
    );
    const hold0 = new Decimal(
      reportZeroCost.results.find((r) => r.strategy === "HOLD")!
        .terminalNetWealthQuote
    );
    const reb0 = new Decimal(
      reportZeroCost.results.find((r) => r.strategy === "REBALANCE")!
        .terminalNetWealthQuote
    );
    const exit0 = new Decimal(
      reportZeroCost.results.find((r) => r.strategy === "EXIT_TO_TOKENS")!
        .terminalNetWealthQuote
    );
    const initialTotal = new Decimal(reportZeroCost.initialTotalWealthQuote!);

    // At 0% shock, y=0, and 0 costs, all 3 strategies preserve exact initial wealth (principal + 1x accrued fees)
    expect(hold0.sub(initialTotal).abs().lt("1e-5")).toBe(true);
    expect(reb0.sub(initialTotal).abs().lt("1e-5")).toBe(true);
    expect(exit0.sub(initialTotal).abs().lt("1e-5")).toBe(true);

    // With $15 rebalance cost, REBALANCE wealth at 0% shock and y=0 drops by exactly $15 (not $30)
    const cost15Scenario: ScenarioInput = {
      ...zeroCostScenario,
      cost: {
        ...zeroCostScenario.cost,
        rebalance: {
          gasQuote: "5",
          swapQuote: "10",
          otherQuote: "0",
          source: "user_assumption",
        },
      },
    };
    const reportCost15 = evaluateScenarioComparison(snapshot, cost15Scenario);
    const reb15 = new Decimal(
      reportCost15.results.find((r) => r.strategy === "REBALANCE")!
        .terminalNetWealthQuote
    );
    expect(hold0.sub(reb15).sub(15).abs().lt("1e-5")).toBe(true);
  });

  // Invariant 6: Identical snapshot and assumptions give identical outputs.
  it("6. Identical snapshot and scenario inputs produce bit-for-bit identical deterministic outputs", () => {
    const snap = DEMO_FIXTURES[0];
    const runA = evaluateScenarioComparison(snap, BASE_SCENARIO, ["run-1"]);
    const runB = evaluateScenarioComparison(snap, BASE_SCENARIO, ["run-1"]);

    expect(JSON.stringify(runA)).toBe(JSON.stringify(runB));
  });

  // Invariant 7: Constant price, identical range, y = 0, positive cost: REBALANCE is strictly worse than HOLD.
  it("7. At constant price (s=0), identical range, y=0, and positive cost, REBALANCE is strictly worse than HOLD", () => {
    const snap: PositionSnapshot = {
      ...DEMO_FIXTURES[0],
      uncollectedFees0Raw: "0",
      uncollectedFees1Raw: "0",
    };
    const report = evaluateScenarioComparison(snap, {
      ...BASE_SCENARIO,
      shocksBps: [0],
      rebalanceTickLower: snap.tickLower,
      rebalanceTickUpper: snap.tickUpper,
      feeYieldBpsPerDay: "0",
    });

    const holdW = new Decimal(
      report.results.find((r) => r.strategy === "HOLD")!.terminalNetWealthQuote
    );
    const rebW = new Decimal(
      report.results.find((r) => r.strategy === "REBALANCE")!
        .terminalNetWealthQuote
    );

    expect(rebW.lt(holdW)).toBe(true);
    expect(report.breakEven[0].case).toBe("NEVER");
  });

  // Invariant 8: EXIT_TO_TOKENS token amounts are invariant across price shocks.
  it("8. EXIT_TO_TOKENS terminal token0 and token1 amounts are invariant across all price shocks", () => {
    const snap = DEMO_FIXTURES[0];
    const report = evaluateScenarioComparison(snap, {
      ...BASE_SCENARIO,
      shocksBps: [-2500, -1000, 0, 1000, 3000],
    });

    const exitResults = report.results.filter(
      (r) => r.strategy === "EXIT_TO_TOKENS"
    );
    expect(exitResults.length).toBe(5);

    const baseAmount0 = exitResults[0].terminalAmount0;
    const baseAmount1 = exitResults[0].terminalAmount1;

    for (const res of exitResults) {
      expect(res.terminalAmount0).toBe(baseAmount0);
      expect(res.terminalAmount1).toBe(baseAmount1);
      expect(res.futureFeesQuote).toBe("0");
    }
  });

  // Invariant 9: Break-even: Delta is about 0 at y*, and the sign flips on the correct side in all four cases.
  it("9. Break-even solver classifies ALWAYS, ABOVE_THRESHOLD, BELOW_THRESHOLD, NEVER and recomputes Delta(y*) ~ 0", () => {
    // Case 1: ALWAYS (A >= 0, B >= 0)
    const always = solveBreakEvenForShock(0, new Decimal(12), new Decimal(2));
    expect(always.case).toBe("ALWAYS");

    // Case 2: ABOVE_THRESHOLD (A < 0, B > 0)
    const above = solveBreakEvenForShock(
      0,
      new Decimal("-15.5"),
      new Decimal("3.1")
    );
    expect(above.case).toBe("ABOVE_THRESHOLD");
    expect(above.requiredYieldBpsPerDay).toBe("5");
    expect(new Decimal(above.deltaAtBreakEvenQuote!).abs().lt("1e-9")).toBe(
      true
    );
    // Check sign flip around y* = 5
    const deltaBelow = new Decimal("-15.5").add(
      new Decimal("4.9").mul("3.1")
    );
    const deltaAbove = new Decimal("-15.5").add(
      new Decimal("5.1").mul("3.1")
    );
    expect(deltaBelow.lt(0)).toBe(true);
    expect(deltaAbove.gt(0)).toBe(true);

    // Case 3: BELOW_THRESHOLD (A > 0, B < 0)
    const below = solveBreakEvenForShock(
      0,
      new Decimal("20"),
      new Decimal("-4")
    );
    expect(below.case).toBe("BELOW_THRESHOLD");
    expect(below.requiredYieldBpsPerDay).toBe("5");
    expect(new Decimal(below.deltaAtBreakEvenQuote!).abs().lt("1e-9")).toBe(
      true
    );
    const deltaBelow2 = new Decimal("20").add(new Decimal("4.9").mul("-4"));
    const deltaAbove2 = new Decimal("20").add(new Decimal("5.1").mul("-4"));
    expect(deltaBelow2.gt(0)).toBe(true);
    expect(deltaAbove2.lt(0)).toBe(true);

    // Case 4: NEVER (A <= 0, B <= 0, not both zero)
    const never = solveBreakEvenForShock(
      0,
      new Decimal("-9.7"),
      new Decimal("-0.5")
    );
    expect(never.case).toBe("NEVER");
  });

  // Invariant 10: phi: path fully inside, fully outside, partially inside, and Ps = P0.
  it("10. Linear-path proxy phi handles path fully inside, fully outside, partially inside, and Ps = P0", () => {
    // Fully inside [3000, 3600]: P0 = 3200 -> Ps = 3500
    expect(computeLinearPathPhi(3200, 3500, 3000, 3600).toNumber()).toBe(1);

    // Fully outside [3000, 3600]: P0 = 3700 -> Ps = 4000
    expect(computeLinearPathPhi(3700, 4000, 3000, 3600).toNumber()).toBe(0);

    // Partially inside [3000, 3600]: P0 = 3300 -> Ps = 3900 (overlap [3300, 3600] = 300 / 600 = 0.5)
    expect(computeLinearPathPhi(3300, 3900, 3000, 3600).toNumber()).toBeCloseTo(
      0.5,
      10
    );

    // Ps = P0 inside range (Pa <= P0 < Pb) -> 1; at or outside Pb -> 0
    expect(computeLinearPathPhi(3300, 3300, 3000, 3600).toNumber()).toBe(1);
    expect(computeLinearPathPhi(3600, 3600, 3000, 3600).toNumber()).toBe(0);
    expect(computeLinearPathPhi(2900, 2900, 3000, 3600).toNumber()).toBe(0);
  });

  // Guardrails: non-zero hook and block mismatch rejection
  it("Rejects non-zero hook address with UNSUPPORTED_POOL and block mismatch with STALE_OR_INCONSISTENT_SNAPSHOT", () => {
    const hooked: PositionSnapshot = {
      ...DEMO_FIXTURES[0],
      hooks: "0x000000000000000000000000000000000000beef",
    };
    expect(() => validateSnapshotConstraints(hooked)).toThrowError(
      /Custom hooks are out of scope/
    );

    const mismatched: PositionSnapshot = {
      ...DEMO_FIXTURES[0],
      provenance: [
        {
          source: "rpc",
          blockNumber: "23481920",
          fetchedAt: "2026-11-30T14:20:00Z",
          verified: true,
        },
        {
          source: "subgraph",
          blockNumber: "23481910",
          fetchedAt: "2026-11-30T14:20:00Z",
          verified: true,
        },
      ],
    };
    expect(() => validateSnapshotConstraints(mismatched)).toThrowError(
      /Snapshot provenance block mismatch/
    );
  });

  it("Calculates position risk metrics accurately", () => {
    const risk = calculatePositionRisk(DEMO_FIXTURES[0]);
    expect(risk.rangeState).toBe("IN_RANGE");
    expect(Number(risk.distanceToLowerBps)).toBeLessThan(0);
    expect(Number(risk.distanceToUpperBps)).toBeGreaterThan(0);
  });
});
