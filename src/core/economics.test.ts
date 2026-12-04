import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { DEMO_FIXTURES } from "@/adapter/fixtures";
import { evaluateScenarioComparison, formatDecimalString, getPrincipalAmountsRaw, getSqrtRatioAtTick } from "./math";
import { PositionSnapshot, ScenarioInput } from "./types";
import { mintAmounts, prepareInventory, rebalanceLedger } from "./ledger";

// Burn amounts were independently generated using @uniswap/v4-sdk 2.4.7 and v3-sdk TickMath.
const sdkVectors = [
  // Base position 3263046 at block 65974178; independently checked against v4 SDK 2.4.7.
  { lo: -204480, hi: -198240, sqrt: "3135349118009407044765287", liquidity: "2446087244582925", amount0: "12495457766474070826", amount1: "7989567124" },
  { lo: -196200, hi: -194000, sqrt: "4330044500370619067584466", liquidity: "18500000000000000", amount0: "35082656443896979180", amount1: "0" },
  { lo: -196200, hi: -194000, sqrt: "4351747850886286647215203", liquidity: "18500000000000000", amount0: "35082656443896979180", amount1: "0" },
  { lo: -196200, hi: -194000, sqrt: "4593190448267698835014912", liquidity: "18500000000000000", amount0: "17378019309277883321", amount1: "56377529275" },
  { lo: -196200, hi: -194000, sqrt: "4857733978281575438621972", liquidity: "18500000000000000", amount0: "0", amount1: "118149191647" },
  { lo: -100, hi: 100, sqrt: "79228162514264337593543950336", liquidity: "1000000000000", amount0: "4987272070", amount1: "4987272070" },
  { lo: -880000, hi: -879000, sqrt: "6334824438", liquidity: "340282366920938463463374607431768211", amount0: "105071670552226133840548936062728404378641738181267177", amount1: "671731381855846" },
  { lo: -400000, hi: -399000, sqrt: "167602707639358571937", liquidity: "100000000000000000", amount0: "1167077636289106791153956", amount1: "5222790" },
  { lo: 1000, hi: 2000, sqrt: "84972555097649348510832105720", liquidity: "123456789123456789", amount0: "3401869248953122", amount1: "2621723356000691" },
  { lo: -100000, hi: 100000, sqrt: "6504256538020985011912221507", liquidity: "987654321000000", amount0: "12023932557233302", amount1: "74425311232408" },
  { lo: 400000, hi: 500000, sqrt: "467753319076567190062726668251522605604", liquidity: "123456789000000000", amount0: "19194433", amount1: "669036611477722758642314702" },
  { lo: -1000, hi: 500, sqrt: "75364347830767020784054125655", liquidity: "92000000000000", amount0: "6988075030822", amount1: "0" },
];
const cost = { gasQuote: "1.2", swapQuote: "8.5", otherQuote: "0", source: "user_assumption" as const };
const scenario: ScenarioInput = { horizonDays: 7, shocksBps: [-1000, 0, 1000], rebalanceTickLower: -196200, rebalanceTickUpper: -194000, feeYieldBpsPerDay: "4", cost: { rebalance: cost, exit: { ...cost, swapQuote: "0" } } };
const zeroCost = { gasQuote: "0", swapQuote: "0", otherQuote: "0", source: "zero_baseline" as const };

describe("G2 economic accounting", () => {
  it.each(sdkVectors)("matches the official SDK burn amounts for $lo to $hi", (v) => {
    const amounts = getPrincipalAmountsRaw(v.sqrt, v.lo, v.hi, v.liquidity);
    expect(amounts.amount0Raw.toString()).toBe(v.amount0);
    expect(amounts.amount1Raw.toString()).toBe(v.amount1);
  });
  it.each([
    { lo: -196200, hi: -194000, sqrt: "4593190448267698835014912", liquidity: "18500000000000000", amount0: "17378019309277883322", amount1: "56377529276" },
    { lo: -100, hi: 100, sqrt: "79228162514264337593543950336", liquidity: "1000000000000", amount0: "4987272071", amount1: "4987272071" },
    { lo: -100, hi: 100, sqrt: "78833030112140176575862854579", liquidity: "1000000000000", amount0: "9999541694", amount1: "0" },
    { lo: -100, hi: 100, sqrt: "79625275426524748796330556128", liquidity: "1000000000000", amount0: "0", amount1: "9999541694" },
  ])("matches official SDK round-up mint amounts", v => {
    const amount = mintAmounts(BigInt(v.sqrt), getSqrtRatioAtTick(v.lo), getSqrtRatioAtTick(v.hi), BigInt(v.liquidity));
    expect(amount.amount0.toString()).toBe(v.amount0);
    expect(amount.amount1.toString()).toBe(v.amount1);
  });
  it.each([
    { current: -200, lower: -100, upper: 100, amount0: 0n, amount1: 10000000n, direction: "amount1" as const },
    { current: 200, lower: -100, upper: 100, amount0: 10000000n, amount1: 0n, direction: "amount0" as const },
  ])("conserves both tokens in one-sided ranges", v => {
    const principal = { amount0: v.amount0, amount1: v.amount1 }, fees = { amount0: 0n, amount1: 0n };
    const { balance, costs } = prepareInventory(principal, fees, true, 6, new Decimal(0));
    const ledger = rebalanceLedger(principal, fees, costs, balance, getSqrtRatioAtTick(v.current), getSqrtRatioAtTick(v.lower), getSqrtRatioAtTick(v.upper));
    expect(ledger.swapIn[v.direction]).toBeGreaterThan(0n);
    expect(ledger.liquidity).toBeGreaterThan(0n);
    for (const key of ["amount0", "amount1"] as const) {
      expect(principal[key] + fees[key] + ledger.swapOut[key]).toBe(costs[key] + ledger.swapIn[key] + ledger.minted[key] + ledger.leftover[key]);
    }
  });
  it("preserves raw inventories across range boundaries and varied balances", () => {
    for (const tick of [-150, -100, -50, 0, 50, 100, 150]) {
      for (let i = 0; i < 5; i++) {
        const principal = { amount0: BigInt(i * 12345), amount1: BigInt((4 - i) * 6789 + 1) };
        const fees = { amount0: 2n, amount1: 3n };
        const { balance, costs } = prepareInventory(principal, fees, true, 6, new Decimal("0.000001"));
        const ledger = rebalanceLedger(principal, fees, costs, balance, getSqrtRatioAtTick(tick), getSqrtRatioAtTick(-100), getSqrtRatioAtTick(100));
        for (const key of ["amount0", "amount1"] as const) {
          expect(principal[key] + fees[key] + ledger.swapOut[key]).toBe(costs[key] + ledger.swapIn[key] + ledger.minted[key] + ledger.leftover[key]);
          expect(ledger.leftover[key]).toBeGreaterThanOrEqual(0n);
        }
      }
    }
  });
  it("uses validated token addresses rather than untrusted token symbols", () => {
    const original = DEMO_FIXTURES[0];
    const spoofed = { ...original, token0: { ...original.token0, symbol: "USDC" }, token1: { ...original.token1, symbol: "WETH" } };
    const normal = evaluateScenarioComparison(original, scenario);
    const report = evaluateScenarioComparison(spoofed, scenario);
    expect(report.displayPriceQuotePerBaseP0).toBe(normal.displayPriceQuotePerBaseP0);
    expect([report.baseSymbol, report.quoteSymbol]).toEqual(["WETH", "USDC"]);
    expect(report.results[0].terminalNetWealthQuote).toBe(normal.results[0].terminalNetWealthQuote);
    const fakeUsdc = { ...original, token1: { ...original.token1, address: "0x0000000000000000000000000000000000000003" as const } };
    expect(() => evaluateScenarioComparison(fakeUsdc, scenario)).toThrow(/validated Base WETH\/USDC/);
  });
  it("rounds quote-denominated costs up and rejects missing quote funds", () => {
    const principal = { amount0: 1n, amount1: 1n }, fees = { amount0: 0n, amount1: 0n };
    const prepared = prepareInventory(principal, fees, true, 6, new Decimal("0.0000001"));
    expect(prepared.costs.amount1).toBe(1n);
    expect(prepared.balance.amount1).toBe(0n);
    expect(() => prepareInventory(principal, fees, true, 6, new Decimal("0.0000011"))).toThrow(/quote-token inventory/);
    expect(formatDecimalString("150", 0)).toBe("150");
  });
  it("includes fee treatment and costs in the deterministic scenario identifier", () => {
    const a = evaluateScenarioComparison(DEMO_FIXTURES[0], scenario);
    const b = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...scenario, feeTreatment: "principal_only" });
    const c = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...scenario, cost: { ...scenario.cost, rebalance: { ...cost, gasQuote: "2" } } });
    expect(new Set([a.scenarioId, b.scenarioId, c.scenarioId]).size).toBe(3);
    expect(evaluateScenarioComparison(DEMO_FIXTURES[0], scenario)).toEqual(a);
  });
  it("preserves zero-cost same-range value within raw-unit rounding", () => {
    const snap = { ...DEMO_FIXTURES[0], uncollectedFees0Raw: "0", uncollectedFees1Raw: "0" };
    const report = evaluateScenarioComparison(snap, { ...scenario, shocksBps: [0], rebalanceTickLower: snap.tickLower, rebalanceTickUpper: snap.tickUpper, feeYieldBpsPerDay: "0", cost: { rebalance: zeroCost, exit: zeroCost } });
    const hold = new Decimal(report.results.find(r => r.strategy === "HOLD")!.terminalNetWealthQuote);
    const reb = new Decimal(report.results.find(r => r.strategy === "REBALANCE")!.terminalNetWealthQuote);
    expect(hold.sub(reb).abs().lte("0.00001")).toBe(true);
  });
  it("accounts token-by-token for fees, costs, idealized swap, mint and nonzero leftovers", () => {
    const report = evaluateScenarioComparison(DEMO_FIXTURES[0], scenario);
    const reb = report.results.find(r => r.strategy === "REBALANCE" && r.shockBps === 0)!;
    const ledger = reb.ledger!;
    for (const token of ["amount0Raw", "amount1Raw"] as const) {
      expect(BigInt(ledger.principal[token]) + BigInt(ledger.fees[token]) + BigInt(ledger.swapOut[token])).toBe(
        BigInt(ledger.costs[token]) + BigInt(ledger.swapIn[token]) + BigInt(ledger.minted[token]) + BigInt(ledger.leftover[token])
      );
      expect(BigInt(ledger.leftover[token])).toBeGreaterThanOrEqual(0n);
    }
    expect(BigInt(ledger.leftover.amount0Raw) + BigInt(ledger.leftover.amount1Raw)).toBeGreaterThan(0n);
    expect(reb.assumptions.join(" ")).toContain("not an executable quote");
    const sqrt = BigInt(DEMO_FIXTURES[0].sqrtPriceX96), ratio = sqrt * sqrt, q192 = 1n << 192n;
    if (BigInt(ledger.swapIn.amount0Raw) > 0n) expect(BigInt(ledger.swapOut.amount1Raw)).toBe(BigInt(ledger.swapIn.amount0Raw) * ratio / q192);
    else expect(BigInt(ledger.swapOut.amount0Raw)).toBe(BigInt(ledger.swapIn.amount1Raw) * q192 / ratio);
  });
  it("does not count known accrued fees or costs twice", () => {
    const input = { ...scenario, shocksBps: [0], feeYieldBpsPerDay: "0", cost: { rebalance: zeroCost, exit: zeroCost } };
    const free = evaluateScenarioComparison(DEMO_FIXTURES[0], input);
    const costed = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...input, cost: { ...input.cost, rebalance: { ...cost, gasQuote: "5", swapQuote: "10" } } });
    const amount = (r: typeof free, s: string) => new Decimal(r.results.find(x => x.strategy === s)!.terminalNetWealthQuote);
    expect(amount(free, "HOLD").sub(free.initialTotalWealthQuote!).abs().lt("0.00001")).toBe(true);
    expect(amount(free, "EXIT_TO_TOKENS").sub(free.initialTotalWealthQuote!).abs().lt("0.00001")).toBe(true);
    expect(amount(free, "REBALANCE").sub(amount(costed, "REBALANCE")).sub(15).abs().lt("0.00001")).toBe(true);
  });
  it("blocks unknown fees by default and requires an explicit principal-only illustration", () => {
    const unknown = DEMO_FIXTURES[2];
    const params = { ...scenario, rebalanceTickLower: -196200, rebalanceTickUpper: -193800 };
    const blocked = evaluateScenarioComparison(unknown, params);
    expect(blocked.status).toBe("INSUFFICIENT_DATA");
    expect(blocked.initialAccruedFeesQuote).toBeNull();
    expect(blocked.initialTotalWealthQuote).toBeNull();
    expect(blocked.results).toHaveLength(0);
    const illustration = evaluateScenarioComparison(unknown, { ...params, feeTreatment: "principal_only" });
    expect(illustration.initialTotalWealthQuote).toBeNull();
    expect(illustration.results).toHaveLength(9);
    expect(illustration.results.every(r => r.warnings.some(w => w.includes("Principal-only")))).toBe(true);
  });
  it("excludes known fees uniformly when principal-only is explicitly selected", () => {
    const report = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...scenario, feeTreatment: "principal_only" });
    expect(new Decimal(report.initialAccruedFeesQuote!).gt(0)).toBe(true);
    expect(report.modeledInitialValueQuote).toBe(report.initialPrincipalQuote);
    expect(report.initialTotalWealthQuote).not.toBe(report.modeledInitialValueQuote);
    expect(report.results.every(r => r.uncollectedFeeClaim0 === null && r.uncollectedFeeClaim1 === null)).toBe(true);
    expect(report.results.find(r => r.strategy === "REBALANCE")!.ledger!.fees).toEqual({ amount0Raw: "0", amount1Raw: "0" });
  });
  it("rejects nonzero costs labeled as a zero-cost baseline", () => {
    expect(() => evaluateScenarioComparison(DEMO_FIXTURES[0], { ...scenario, cost: { ...scenario.cost, rebalance: { ...zeroCost, gasQuote: "1" } } })).toThrow(/Invalid scenario parameters/);
  });
  it("never invents quote funds for costs, and leaves EXIT inventory fixed", () => {
    const insufficient = evaluateScenarioComparison(DEMO_FIXTURES[0], { ...scenario, cost: { ...scenario.cost, exit: { ...zeroCost, gasQuote: "999999999999999", source: "user_assumption" } } });
    expect(insufficient.status).toBe("INSUFFICIENT_DATA");
    expect(insufficient.results).toHaveLength(0);
    expect(insufficient.recommendation).toContain("quote-token inventory");
    const exits = evaluateScenarioComparison(DEMO_FIXTURES[0], scenario).results.filter(r => r.strategy === "EXIT_TO_TOKENS");
    expect(new Set(exits.map(r => `${r.terminalAmount0}:${r.terminalAmount1}`)).size).toBe(1);
    expect(exits.every(r => r.futureFeesQuote === "0" && r.ledger?.swapIn.amount0Raw === "0" && r.ledger?.swapIn.amount1Raw === "0")).toBe(true);
  });
  it("models canonical shocks correctly with reversed token ordering and quote-token costs", () => {
    const original = DEMO_FIXTURES[0];
    const sqrt = getSqrtRatioAtTick(-original.tickCurrent);
    const low = -original.tickUpper, high = -original.tickLower;
    const raw = getPrincipalAmountsRaw(sqrt, low, high, original.liquidityRaw);
    const inverted: PositionSnapshot = { ...original, token0: original.token1, token1: original.token0, tickLower: low, tickUpper: high, tickCurrent: -original.tickCurrent, sqrtPriceX96: sqrt.toString(), principal0Raw: raw.amount0Raw.toString(), principal1Raw: raw.amount1Raw.toString(), uncollectedFees0Raw: original.uncollectedFees1Raw, uncollectedFees1Raw: original.uncollectedFees0Raw };
    const report = evaluateScenarioComparison(inverted, { ...scenario, shocksBps: [0, 1000], rebalanceTickLower: low, rebalanceTickUpper: high });
    const at0 = report.results.find(r => r.strategy === "REBALANCE" && r.shockBps === 0)!;
    const atPlus = report.results.find(r => r.strategy === "REBALANCE" && r.shockBps === 1000)!;
    expect(new Decimal(atPlus.terminalPriceQuote).div(at0.terminalPriceQuote).sub(new Decimal(1).div("1.1")).abs().lt("0.00000001")).toBe(true);
    expect(BigInt(at0.ledger!.costs.amount0Raw)).toBe(9700000n);
    expect(at0.ledger!.costs.amount1Raw).toBe("0");
  });
});
