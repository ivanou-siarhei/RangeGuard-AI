import Decimal from "decimal.js";
import { keccak256, stringToHex } from "viem";
import { prepareInventory, rebalanceLedger } from "./ledger";
import {
  BreakEven,
  BreakEvenCase,
  ComparisonReport,
  DecisionStatus,
  DecimalString,
  PositionSnapshot,
  RangeGuardError,
  RiskMetrics,
  ScenarioInput,
  ScenarioInputSchema,
  StrategyScenarioResult,
  Token,
} from "./types";

// Configure Decimal for deterministic financial arithmetic with no scientific notation
Decimal.set({
  precision: 120,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -60,
  toExpPos: 60,
});

const ZERO_BI = BigInt(0);
const ONE_BI = BigInt(1);
const TWO_BI = BigInt(2);
const SHIFT_32_BI = BigInt(32);
const SHIFT_96_BI = BigInt(96);
const SHIFT_128_BI = BigInt(128);
const TWO_POW_32_BI = ONE_BI << SHIFT_32_BI;
export const Q96BI = ONE_BI << SHIFT_96_BI;
export const Q96_DEC = new Decimal(2).pow(96);
export const MIN_TICK = -887272;
export const MAX_TICK = 887272;
export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const BASE_WETH = "0x4200000000000000000000000000000000000006";

/**
 * Formats a Decimal to a canonical DecimalString without scientific notation.
 * Rounding mode: ROUND_HALF_UP to `maxDecimals` fractional digits.
 */
export function formatDecimalString(
  value: Decimal | number | string,
  maxDecimals = 8
): DecimalString {
  const d = new Decimal(value);
  if (d.isZero()) return "0";
  const rounded = d.toDecimalPlaces(maxDecimals, Decimal.ROUND_HALF_UP);
  if (rounded.isZero()) return "0";
  const fixed = rounded.toFixed(maxDecimals);
  if (maxDecimals === 0) return fixed;
  return fixed.replace(/\.?0+$/, "");
}

/**
 * Exact Uniswap v3/v4 TickMath.getSqrtRatioAtTick in BigInt.
 * Matches Solidity reference implementation across [MIN_TICK, MAX_TICK].
 */
export function getSqrtRatioAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) {
    throw new RangeGuardError(
      "INVALID_INPUT",
      `Tick ${tick} is outside valid Uniswap v4 bounds [${MIN_TICK}, ${MAX_TICK}]`
    );
  }
  const absTick = BigInt(tick < 0 ? -tick : tick);

  let ratio =
    (absTick & BigInt(0x1)) !== ZERO_BI
      ? BigInt("0xfffcb933bd6fad37aa2d162d1a594001")
      : BigInt("0x100000000000000000000000000000000");
  if ((absTick & BigInt(0x2)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xfff97272373d413259a46990580e213a")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x4)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xfff2e50f5f656932ef12357cf3c7fdcc")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x8)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xffe5caca7e10e4e61c3624eaa0941cd0")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x10)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xffcb9843d60f6159c9db58835c926644")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x20)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xff973b41fa98c081472e6896dfb254c0")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x40)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xff2ea16466c96a3843ec78b326b52861")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x80)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xfe5dee046a99a2a811c461f1969c3053")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x100)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xfcbe86c7900a88aedcffc83b479aa3a4")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x200)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xf987a7253ac413176f2b074cf7815e54")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x400)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xf3392b0822b70005940c7a398e4b70f3")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x800)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xe7159475a2c29b7443b29c7fa6e889d9")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x1000)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xd097f3bdfd2022b8845ad8f792aa5825")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x2000)) !== ZERO_BI)
    ratio = (ratio * BigInt("0xa9f746462d870fdf8a65dc1f90e061e5")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x4000)) !== ZERO_BI)
    ratio = (ratio * BigInt("0x70d869a156d2a1b890bb3df62baf32f7")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x8000)) !== ZERO_BI)
    ratio = (ratio * BigInt("0x31be135f97d08fd981231505542fcfa6")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x10000)) !== ZERO_BI)
    ratio = (ratio * BigInt("0x9aa508b5b7a84e1c677de54f3e99bc9")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x20000)) !== ZERO_BI)
    ratio = (ratio * BigInt("0x5d6af8dedb81196699c329225ee604")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x40000)) !== ZERO_BI)
    ratio = (ratio * BigInt("0x2216e584f5fa1ea926041bedfe98")) >> SHIFT_128_BI;
  if ((absTick & BigInt(0x80000)) !== ZERO_BI)
    ratio = (ratio * BigInt("0x48a170391f7dc42444e8fa2")) >> SHIFT_128_BI;

  if (tick > 0) {
    ratio =
      BigInt("0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff") /
      ratio;
  }

  return (
    (ratio >> SHIFT_32_BI) +
    (ratio % TWO_POW_32_BI === ZERO_BI ? ZERO_BI : ONE_BI)
  );
}

/**
 * Exact Uniswap v4 SqrtPriceMath.getAmount0Delta (rounded down for principal claims).
 */
export function getAmount0DeltaRaw(
  sqrtRatioAX96: bigint,
  sqrtRatioBX96: bigint,
  liquidity: bigint
): bigint {
  if (liquidity <= ZERO_BI) return ZERO_BI;
  const [lower, upper] =
    sqrtRatioAX96 < sqrtRatioBX96
      ? [sqrtRatioAX96, sqrtRatioBX96]
      : [sqrtRatioBX96, sqrtRatioAX96];
  if (lower <= ZERO_BI || upper <= lower) return ZERO_BI;
  const numerator1 = liquidity << SHIFT_96_BI;
  const numerator2 = upper - lower;
  return (numerator1 * numerator2) / upper / lower;
}

/**
 * Exact Uniswap v4 SqrtPriceMath.getAmount1Delta (rounded down for principal claims).
 */
export function getAmount1DeltaRaw(
  sqrtRatioAX96: bigint,
  sqrtRatioBX96: bigint,
  liquidity: bigint
): bigint {
  if (liquidity <= ZERO_BI) return ZERO_BI;
  const [lower, upper] =
    sqrtRatioAX96 < sqrtRatioBX96
      ? [sqrtRatioAX96, sqrtRatioBX96]
      : [sqrtRatioBX96, sqrtRatioAX96];
  if (upper <= lower) return ZERO_BI;
  return (liquidity * (upper - lower)) / Q96BI;
}

/**
 * Computes raw BigInt token0 and token1 principal amounts for a Uniswap v4 position
 * at a given sqrtPriceX96, tickLower, tickUpper, and liquidityRaw.
 */
export function getPrincipalAmountsRaw(
  sqrtPriceX96Input: bigint | string,
  tickLower: number,
  tickUpper: number,
  liquidityInput: bigint | string
): { amount0Raw: bigint; amount1Raw: bigint } {
  if (tickLower >= tickUpper) {
    throw new RangeGuardError(
      "INVALID_INPUT",
      `tickLower (${tickLower}) must be less than tickUpper (${tickUpper})`
    );
  }
  const sqrtPriceX96 = BigInt(sqrtPriceX96Input);
  const liquidity = BigInt(liquidityInput);
  if (sqrtPriceX96 <= ZERO_BI) {
    throw new RangeGuardError("INVALID_INPUT", "Square-root price must be positive");
  }
  if (sqrtPriceX96 < getSqrtRatioAtTick(MIN_TICK) || sqrtPriceX96 > getSqrtRatioAtTick(MAX_TICK)) {
    throw new RangeGuardError("INVALID_INPUT", "Square-root price is outside supported tick bounds");
  }
  if (liquidity < ZERO_BI) {
    throw new RangeGuardError("INVALID_INPUT", "Liquidity cannot be negative");
  }
  if (liquidity > (ONE_BI << 128n) - ONE_BI) {
    throw new RangeGuardError("INVALID_INPUT", "Liquidity exceeds the protocol uint128 limit");
  }
  if (liquidity === ZERO_BI) {
    return { amount0Raw: ZERO_BI, amount1Raw: ZERO_BI };
  }

  const sqrtRatioAX96 = getSqrtRatioAtTick(tickLower);
  const sqrtRatioBX96 = getSqrtRatioAtTick(tickUpper);

  if (sqrtPriceX96 <= sqrtRatioAX96) {
    return {
      amount0Raw: getAmount0DeltaRaw(sqrtRatioAX96, sqrtRatioBX96, liquidity),
      amount1Raw: ZERO_BI,
    };
  } else if (sqrtPriceX96 < sqrtRatioBX96) {
    return {
      amount0Raw: getAmount0DeltaRaw(sqrtPriceX96, sqrtRatioBX96, liquidity),
      amount1Raw: getAmount1DeltaRaw(sqrtRatioAX96, sqrtPriceX96, liquidity),
    };
  } else {
    return {
      amount0Raw: ZERO_BI,
      amount1Raw: getAmount1DeltaRaw(sqrtRatioAX96, sqrtRatioBX96, liquidity),
    };
  }
}

/**
 * Converts sqrtPriceX96 to canonical human-readable price P (token1 units per token0).
 * P = (sqrtPriceX96 / 2^96)^2 * 10^(decimals0 - decimals1)
 */
export function sqrtPriceX96ToCanonicalPrice(
  sqrtPriceX96Input: string | bigint,
  decimals0: number,
  decimals1: number
): Decimal {
  const sqrtRatio = new Decimal(sqrtPriceX96Input.toString()).div(Q96_DEC);
  const rawPrice = sqrtRatio.mul(sqrtRatio);
  const decimalScale = new Decimal(10).pow(decimals0 - decimals1);
  return rawPrice.mul(decimalScale);
}

/**
 * Converts a canonical price P (token1 per token0) back to sqrtPriceX96 BigInt.
 */
export function canonicalPriceToSqrtPriceX96(
  priceCanonical: Decimal | string | number,
  decimals0: number,
  decimals1: number
): bigint {
  const p = new Decimal(priceCanonical);
  if (p.lte(0)) {
    throw new RangeGuardError("INVALID_INPUT", "Price must be positive");
  }
  const decimalScale = new Decimal(10).pow(decimals0 - decimals1);
  const rawPrice = p.div(decimalScale);
  const sqrtRatioX96 = rawPrice.sqrt().mul(Q96_DEC).floor();
  return BigInt(sqrtRatioX96.toFixed(0));
}

/**
 * Converts a tick to canonical human-readable price P (token1 per token0).
 */
export function tickToCanonicalPrice(
  tick: number,
  decimals0: number,
  decimals1: number
): Decimal {
  const sqrtRatioX96 = getSqrtRatioAtTick(tick);
  return sqrtPriceX96ToCanonicalPrice(sqrtRatioX96, decimals0, decimals1);
}

/**
 * Sanitizes a token symbol against prompt injection or control strings for display,
 * while preserving the underlying symbol identity.
 */
export function sanitizeTokenSymbol(rawSymbol: string): string {
  const clean = rawSymbol.replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 12);
  return clean || "TOKEN";
}

/**
 * Normalizes a pair of tokens (token0, token1) and sqrtPriceX96 into:
 * - canonicalP: human-readable token1 per token0
 * - quotePerBaseP: human-readable Quote (stablecoin) per Base asset (e.g. USDC per WETH)
 * - isToken1Quote: true if token1 is the quote token, false if token0 is the quote token
 *
 * Satisfies Section 3: "P is human-readable token1 units per token0. sqrtPriceX96 is raw;
 * adjust for decimals. Never assume ETH is token0. Show 'USDC per WETH' by inversion for
 * readability, then map back to canonical P."
 */
export function normalizePairPrice(
  sqrtPriceX96Input: string | bigint,
  token0: Token,
  token1: Token
): {
  canonicalP: Decimal;
  quotePerBaseP: Decimal;
  isToken1Quote: boolean;
  baseToken: Token;
  quoteToken: Token;
} {
  const canonicalP = sqrtPriceX96ToCanonicalPrice(
    sqrtPriceX96Input,
    token0.decimals,
    token1.decimals
  );

  const token0IsStable = token0.address.toLowerCase() === BASE_USDC;
  const token1IsStable = token1.address.toLowerCase() === BASE_USDC;
  if (token0IsStable === token1IsStable) {
    throw new RangeGuardError("UNSUPPORTED_POOL", "A verified Base USDC quote token is required.", 422);
  }
  const isToken1Quote = token1IsStable;

  if (isToken1Quote) {
    return {
      canonicalP,
      quotePerBaseP: canonicalP,
      isToken1Quote: true,
      baseToken: token0,
      quoteToken: token1,
    };
  } else {
    return {
      canonicalP,
      quotePerBaseP: new Decimal(1).div(canonicalP),
      isToken1Quote: false,
      baseToken: token1,
      quoteToken: token0,
    };
  }
}

/**
 * Converts raw integer token amount to Decimal human units.
 */
export function rawToHumanDecimal(
  rawAmount: string | bigint,
  decimals: number
): Decimal {
  return new Decimal(rawAmount.toString()).div(new Decimal(10).pow(decimals));
}

/**
 * Explanatory & high-precision Decimal concentrated-liquidity identity from Section 4:
 * Let P be canonical quote-per-base price, Pa < Pb tick bounds, L scaled liquidity:
 * - If P <= Pa: x = L(1/a - 1/b), y = 0
 * - If Pa < P < Pb: x = L(1/s - 1/b), y = L(s - a)
 * - If P >= Pb: x = 0, y = L(b - a)
 *
 * Here L_human = liquidityRaw / 10^((decimalsBase + decimalsQuote)/2).
 */
export function getAmountsFromHumanLiquidity(
  priceP: Decimal,
  pricePa: Decimal,
  pricePb: Decimal,
  liquidityHuman: Decimal
): { amountBase: Decimal; amountQuote: Decimal } {
  if (liquidityHuman.lte(0)) {
    return { amountBase: new Decimal(0), amountQuote: new Decimal(0) };
  }
  const [pa, pb] = pricePa.lt(pricePb)
    ? [pricePa, pricePb]
    : [pricePb, pricePa];
  const a = pa.sqrt();
  const b = pb.sqrt();
  const s = priceP.sqrt();

  if (priceP.lte(pa)) {
    const x = liquidityHuman.mul(new Decimal(1).div(a).sub(new Decimal(1).div(b)));
    return {
      amountBase: Decimal.max(0, x),
      amountQuote: new Decimal(0),
    };
  } else if (priceP.lt(pb)) {
    const x = liquidityHuman.mul(new Decimal(1).div(s).sub(new Decimal(1).div(b)));
    const y = liquidityHuman.mul(s.sub(a));
    return {
      amountBase: Decimal.max(0, x),
      amountQuote: Decimal.max(0, y),
    };
  } else {
    const y = liquidityHuman.mul(b.sub(a));
    return {
      amountBase: new Decimal(0),
      amountQuote: Decimal.max(0, y),
    };
  }
}

/**
 * Computes the fraction phi in [0, 1] of the horizon during which a linear price path
 * from P0 to Ps lies inside the strategy's range [Pa, Pb] (Section 4).
 *
 * "It equals the length of the overlap between [min(P0,Ps), max(P0,Ps)] and [Pa, Pb],
 * divided by |Ps - P0|. If Ps = P0, phi is 1 when Pa <= P0 < Pb, otherwise 0."
 */
export function computeLinearPathPhi(
  p0Input: Decimal | number | string,
  psInput: Decimal | number | string,
  paInput: Decimal | number | string,
  pbInput: Decimal | number | string
): Decimal {
  const p0 = new Decimal(p0Input);
  const ps = new Decimal(psInput);
  const rawA = new Decimal(paInput);
  const rawB = new Decimal(pbInput);
  const [pa, pb] = rawA.lte(rawB) ? [rawA, rawB] : [rawB, rawA];

  const pathLen = ps.sub(p0).abs();
  if (pathLen.isZero()) {
    return p0.gte(pa) && p0.lt(pb) ? new Decimal(1) : new Decimal(0);
  }

  const pathMin = Decimal.min(p0, ps);
  const pathMax = Decimal.max(p0, ps);

  const overlapLow = Decimal.max(pathMin, pa);
  const overlapHigh = Decimal.min(pathMax, pb);
  const overlap = Decimal.max(new Decimal(0), overlapHigh.sub(overlapLow));

  return Decimal.min(new Decimal(1), overlap.div(pathLen));
}

/**
 * Solves closed-form break-even fee yield y* (in bps/day and APR %) from Section 4:
 * Delta(y) = W(REBALANCE, s) - W(HOLD, s) = A + y * B
 * where:
 *   A = REBALANCE minus HOLD terminal wealth at y = 0, after costs.
 *   B = (H / 10000) * (k * V0_R * phi_R - V0_H * phi_H).
 */
export const BREAK_EVEN_QUOTE_TOLERANCE = new Decimal("1e-12");
export const BREAK_EVEN_COEFFICIENT_TOLERANCE = new Decimal("1e-18");

export function solveBreakEvenForShock(
  shockBps: number,
  aTerm: Decimal,
  bTerm: Decimal
): BreakEven {
  if (!aTerm.isFinite() || !bTerm.isFinite()) {
    throw new RangeGuardError("INSUFFICIENT_DATA", "Non-finite break-even coefficients.", 422);
  }
  // A is measured in quote units; B in quote units per bps/day.
  const aZero = aTerm.abs().lte(BREAK_EVEN_QUOTE_TOLERANCE);
  const bZero = bTerm.abs().lte(BREAK_EVEN_COEFFICIENT_TOLERANCE);

  const aNorm = aZero ? new Decimal(0) : aTerm;
  const bNorm = bZero ? new Decimal(0) : bTerm;

  let brkCase: BreakEvenCase;
  let requiredYieldBpsPerDay: DecimalString | null = null;
  let requiredAprPct: DecimalString | null = null;
  let deltaAtBreakEvenQuote: DecimalString | null = null;
  let boundaryIsTie = false;
  let verdictSummary: string;

  if (aZero && bZero) {
    brkCase = "TIE";
    boundaryIsTie = true;
    verdictSummary = "After applying the stated zero tolerances, HOLD and REBALANCE tie for all non-negative assumed yields.";
  } else if (aNorm.gte(0) && bNorm.gte(0)) {
    brkCase = "ALWAYS";
    boundaryIsTie = aZero;
    verdictSummary = aZero
      ? "After applying the stated zero tolerances, the strategies tie at zero yield; REBALANCE wins for positive assumed yield."
      : "After applying the stated zero tolerances, REBALANCE wins at every non-negative assumed yield.";
  } else if (aNorm.lt(0) && bNorm.gt(0)) {
    brkCase = "ABOVE_THRESHOLD";
    const yStar = aNorm.neg().div(bNorm);
    requiredYieldBpsPerDay = yStar.toSignificantDigits(100).toFixed();
    requiredAprPct = new Decimal(requiredYieldBpsPerDay).mul(365).div(100).toSignificantDigits(100).toFixed();
    const deltaCheck = aTerm.add(new Decimal(requiredYieldBpsPerDay).mul(bTerm));
    if (deltaCheck.abs().gt(BREAK_EVEN_QUOTE_TOLERANCE)) throw new RangeGuardError("INSUFFICIENT_DATA", "Break-even threshold cannot be represented within quote tolerance.", 422);
    deltaAtBreakEvenQuote = deltaCheck.toSignificantDigits(100).toFixed();
    boundaryIsTie = true;
    verdictSummary = "REBALANCE wins above the threshold; HOLD wins below it; equality is a tie.";
  } else if (aNorm.gt(0) && bNorm.lt(0)) {
    brkCase = "BELOW_THRESHOLD";
    const yStar = aNorm.neg().div(bNorm);
    requiredYieldBpsPerDay = yStar.toSignificantDigits(100).toFixed();
    requiredAprPct = new Decimal(requiredYieldBpsPerDay).mul(365).div(100).toSignificantDigits(100).toFixed();
    const deltaCheck = aTerm.add(new Decimal(requiredYieldBpsPerDay).mul(bTerm));
    if (deltaCheck.abs().gt(BREAK_EVEN_QUOTE_TOLERANCE)) throw new RangeGuardError("INSUFFICIENT_DATA", "Break-even threshold cannot be represented within quote tolerance.", 422);
    deltaAtBreakEvenQuote = deltaCheck.toSignificantDigits(100).toFixed();
    boundaryIsTie = true;
    verdictSummary = "REBALANCE wins below the threshold; HOLD wins above it; equality is a tie.";
  } else {
    brkCase = "NEVER";
    boundaryIsTie = aZero;
    verdictSummary = aZero
      ? "After applying the stated zero tolerances, the strategies tie at zero yield; HOLD wins for positive assumed yield."
      : "After applying the stated zero tolerances, HOLD wins at every non-negative assumed yield.";
  }

  return {
    shockBps,
    case: brkCase,
    requiredYieldBpsPerDay,
    requiredAprPct,
    aTermQuote: aTerm.toSignificantDigits(100).toFixed(),
    bTermPerBpsDay: bTerm.toSignificantDigits(100).toFixed(),
    deltaAtBreakEvenQuote,
    boundaryIsTie,
    verdictSummary,
  };
}

/**
 * Validates pool key and snapshot invariants per Section 2 & Section 3:
 * - No hooks (hooks === 0x0000...0000)
 * - Validated pool key (currency0, currency1, fee, tickSpacing, hooks)
 * - At least one stable quote token
 * - Consistent provenance block numbers
 */
export function validateSnapshotConstraints(snapshot: PositionSnapshot): void {
  if (!Number.isInteger(snapshot.tickSpacing) || snapshot.tickSpacing <= 0 || snapshot.tickSpacing > 32767) {
    throw new RangeGuardError("INVALID_INPUT", "Pool tick spacing must be a positive supported integer.", 400);
  }
  if (
    !snapshot.hooks ||
    snapshot.hooks.toLowerCase() !== ZERO_ADDRESS.toLowerCase()
  ) {
    throw new RangeGuardError(
      "UNSUPPORTED_POOL",
      `Custom hooks are out of scope in RangeGuard v0.2. Detected non-zero hook address: ${snapshot.hooks}`,
      422,
      { hooks: snapshot.hooks, tokenId: snapshot.tokenId }
    );
  }

  if (snapshot.tickLower >= snapshot.tickUpper) {
    throw new RangeGuardError(
      "INVALID_INPUT",
      `Invalid position tick bounds: tickLower (${snapshot.tickLower}) >= tickUpper (${snapshot.tickUpper})`,
      400
    );
  }
  if (snapshot.tickLower % snapshot.tickSpacing !== 0 || snapshot.tickUpper % snapshot.tickSpacing !== 0) {
    throw new RangeGuardError("INVALID_INPUT", "Position ticks must align with pool tick spacing.", 400);
  }

  const tokens = [snapshot.token0, snapshot.token1];
  const weth = tokens.find(token => token.address.toLowerCase() === BASE_WETH);
  const usdc = tokens.find(token => token.address.toLowerCase() === BASE_USDC);
  if (snapshot.chainId !== 8453 || !weth || !usdc || weth.decimals !== 18 || usdc.decimals !== 6) {
    throw new RangeGuardError(
      "UNSUPPORTED_POOL",
      "Only the validated Base WETH/USDC pair is supported.",
      422
    );
  }

  // Verify snapshot consistency across on-chain provenance sources
  const blockNumbers = snapshot.provenance
    .filter((p) => p.blockNumber !== undefined)
    .map((p) => p.blockNumber!);

  const uniqueBlocks = Array.from(new Set(blockNumbers));
  if (
    uniqueBlocks.length > 1 ||
    (uniqueBlocks.length === 1 && uniqueBlocks[0] !== snapshot.blockNumber)
  ) {
    throw new RangeGuardError(
      "STALE_OR_INCONSISTENT_SNAPSHOT",
      `Snapshot provenance block mismatch: snapshot pinned to ${snapshot.blockNumber}, but sources reported [${uniqueBlocks.join(", ")}]. Blocking recommendation.`,
      409,
      { snapshotBlock: snapshot.blockNumber, sourceBlocks: uniqueBlocks }
    );
  }

  const unverifiedOnChain = snapshot.provenance.some(
    (p) => p.source === "rpc" && !p.verified
  );
  if (unverifiedOnChain) {
    throw new RangeGuardError(
      "STALE_OR_INCONSISTENT_SNAPSHOT",
      "Position or pool state is marked unverified at the pinned block. Recommendations are blocked.",
      409
    );
  }
}

/**
 * Computes position risk, composition, and edge distances in bps (Tool 2: calculate_risk).
 */
export function calculatePositionRisk(snapshot: PositionSnapshot): RiskMetrics {
  validateSnapshotConstraints(snapshot);

  const norm = normalizePairPrice(
    snapshot.sqrtPriceX96,
    snapshot.token0,
    snapshot.token1
  );

  const p0Quote = norm.quotePerBaseP;
  const rawPa = tickToCanonicalPrice(
    snapshot.tickLower,
    snapshot.token0.decimals,
    snapshot.token1.decimals
  );
  const rawPb = tickToCanonicalPrice(
    snapshot.tickUpper,
    snapshot.token0.decimals,
    snapshot.token1.decimals
  );

  const paQuote = norm.isToken1Quote
    ? rawPa
    : new Decimal(1).div(rawPb);
  const pbQuote = norm.isToken1Quote
    ? rawPb
    : new Decimal(1).div(rawPa);

  let rangeState: "IN_RANGE" | "BELOW_RANGE" | "ABOVE_RANGE";
  if (p0Quote.lte(paQuote)) {
    rangeState = "BELOW_RANGE";
  } else if (p0Quote.gte(pbQuote)) {
    rangeState = "ABOVE_RANGE";
  } else {
    rangeState = "IN_RANGE";
  }

  const distLowerBps = paQuote.sub(p0Quote).div(p0Quote).mul(10000);
  const distUpperBps = pbQuote.sub(p0Quote).div(p0Quote).mul(10000);

  const amount0 = rawToHumanDecimal(
    snapshot.principal0Raw,
    snapshot.token0.decimals
  );
  const amount1 = rawToHumanDecimal(
    snapshot.principal1Raw,
    snapshot.token1.decimals
  );

  const value0Quote = norm.isToken1Quote ? amount0.mul(p0Quote) : amount0;
  const value1Quote = norm.isToken1Quote ? amount1 : amount1.mul(p0Quote);
  const totalPrincipalQuote = value0Quote.add(value1Quote);

  const pct0 = totalPrincipalQuote.gt(0)
    ? value0Quote.div(totalPrincipalQuote).mul(100)
    : new Decimal(0);
  const pct1 = totalPrincipalQuote.gt(0)
    ? value1Quote.div(totalPrincipalQuote).mul(100)
    : new Decimal(0);

  const feesKnown =
    snapshot.uncollectedFees0Raw !== null &&
    snapshot.uncollectedFees1Raw !== null;

  let uncollectedFees0: DecimalString | null = null;
  let uncollectedFees1: DecimalString | null = null;
  let uncollectedFeesQuote: DecimalString | null = null;

  if (feesKnown) {
    const f0 = rawToHumanDecimal(
      snapshot.uncollectedFees0Raw!,
      snapshot.token0.decimals
    );
    const f1 = rawToHumanDecimal(
      snapshot.uncollectedFees1Raw!,
      snapshot.token1.decimals
    );
    const fQuote = norm.isToken1Quote
      ? f0.mul(p0Quote).add(f1)
      : f1.mul(p0Quote).add(f0);
    uncollectedFees0 = formatDecimalString(f0, snapshot.token0.decimals);
    uncollectedFees1 = formatDecimalString(f1, snapshot.token1.decimals);
    uncollectedFeesQuote = formatDecimalString(fQuote, 6);
  }

  const caveats: string[] = [
    "Quote unit is USDC; a stablecoin is not guaranteed to remain $1.00.",
    "Concentrated liquidity principal is derived from the snapshot price and liquidity.",
  ];
  if (!feesKnown) {
    caveats.push(
      "Uncollected fees are UNAVAILABLE (null) at this snapshot and are never silently treated as zero."
    );
  }

  return {
    snapshotId:
      snapshot.snapshotId ??
      `snap-${snapshot.chainId}-${snapshot.tokenId}-${snapshot.blockNumber}`,
    rangeState,
    currentPriceQuote: formatDecimalString(p0Quote, 6),
    lowerPriceQuote: formatDecimalString(paQuote, 6),
    upperPriceQuote: formatDecimalString(pbQuote, 6),
    distanceToLowerBps: formatDecimalString(distLowerBps, 2),
    distanceToUpperBps: formatDecimalString(distUpperBps, 2),
    distanceToEdgesBps: {
      lowerBps: formatDecimalString(distLowerBps, 2),
      upperBps: formatDecimalString(distUpperBps, 2),
    },
    composition: {
      amount0: formatDecimalString(amount0, snapshot.token0.decimals),
      amount1: formatDecimalString(amount1, snapshot.token1.decimals),
      value0Quote: formatDecimalString(value0Quote, 6),
      value1Quote: formatDecimalString(value1Quote, 6),
      pct0: formatDecimalString(pct0, 2),
      pct1: formatDecimalString(pct1, 2),
      uncollectedFees0,
      uncollectedFees1,
      uncollectedFeesQuote,
    },
    caveats,
  };
}

/** Deterministic scenario comparison with per-shock conditional break-even. */
export function evaluateScenarioComparison(
  snapshot: PositionSnapshot,
  scenarioInputRaw: ScenarioInput,
  toolRunIds: string[] = []
): ComparisonReport {
  validateSnapshotConstraints(snapshot);
  const parsed = ScenarioInputSchema.safeParse(scenarioInputRaw);
  if (!parsed.success) throw new RangeGuardError("INVALID_INPUT", "Invalid scenario parameters.", 400);
  const scenario = parsed.data;
  if (scenario.rebalanceTickLower % snapshot.tickSpacing !== 0 || scenario.rebalanceTickUpper % snapshot.tickSpacing !== 0) {
    throw new RangeGuardError("INVALID_INPUT", "Rebalance ticks must align with pool tick spacing.", 400);
  }
  if (!new Decimal(scenario.cost.exit.swapQuote).isZero()) throw new RangeGuardError("INVALID_INPUT", "EXIT_TO_TOKENS does not model a swap.", 400);
  const norm = normalizePairPrice(snapshot.sqrtPriceX96, snapshot.token0, snapshot.token1);
  const p0 = norm.canonicalP;
  const p0Quote = norm.quotePerBaseP;
  // Labels follow the validated contract addresses, not untrusted token metadata.
  const baseSymbol = "WETH";
  const quoteSymbol = "USDC";
  const snapshotId = snapshot.snapshotId ?? `snap-${snapshot.chainId}-${snapshot.tokenId}-${snapshot.blockNumber}`;
  const scenarioId = `scen-${keccak256(stringToHex(JSON.stringify(scenario)))}`;
  const sqrt0 = BigInt(snapshot.sqrtPriceX96);
  const originalLiquidity = BigInt(snapshot.liquidityRaw);
  const principalRaw = getPrincipalAmountsRaw(sqrt0, snapshot.tickLower, snapshot.tickUpper, originalLiquidity);
  const principal = { amount0: principalRaw.amount0Raw, amount1: principalRaw.amount1Raw };
  if (principal.amount0.toString() !== snapshot.principal0Raw || principal.amount1.toString() !== snapshot.principal1Raw) {
    throw new RangeGuardError("STALE_OR_INCONSISTENT_SNAPSHOT", "Principal does not match the snapshot liquidity and price.", 409);
  }
  const known = snapshot.uncollectedFees0Raw !== null && snapshot.uncollectedFees1Raw !== null;
  const actualFees = known ? { amount0: BigInt(snapshot.uncollectedFees0Raw!), amount1: BigInt(snapshot.uncollectedFees1Raw!) } : null;
  if (actualFees && (actualFees.amount0 < 0n || actualFees.amount1 < 0n)) throw new RangeGuardError("INVALID_INPUT", "Accrued fee balances cannot be negative.", 400);
  const zero = { amount0: 0n, amount1: 0n };
  const fees = scenario.feeTreatment === "principal_only" ? zero : actualFees;
  const human = (value: bigint, index: 0 | 1) => rawToHumanDecimal(value, index === 0 ? snapshot.token0.decimals : snapshot.token1.decimals);
  const valueAt = (pair: { amount0: bigint; amount1: bigint }, quotePrice: Decimal) => norm.isToken1Quote
    ? human(pair.amount0, 0).mul(quotePrice).add(human(pair.amount1, 1))
    : human(pair.amount0, 0).add(human(pair.amount1, 1).mul(quotePrice));
  const humanString = (value: bigint, index: 0 | 1) => formatDecimalString(human(value, index), index === 0 ? snapshot.token0.decimals : snapshot.token1.decimals);
  const principalValue = valueAt(principal, p0Quote);
  const actualFeeValue = actualFees ? valueAt(actualFees, p0Quote) : null;
  const totalValue = actualFeeValue ? principalValue.add(actualFeeValue) : null;
  const modeledValue = fees ? principalValue.add(valueAt(fees, p0Quote)) : null;
  const baseReport = {
    snapshotId, scenarioId, status: "INSUFFICIENT_DATA" as const,
    canonicalPriceP0: formatDecimalString(p0, 18), displayPriceQuotePerBaseP0: formatDecimalString(p0Quote, 6),
    baseSymbol, quoteSymbol, initialPrincipalQuote: formatDecimalString(principalValue, 6),
    initialAccruedFeesQuote: actualFeeValue === null ? null : formatDecimalString(actualFeeValue, 6),
    initialTotalWealthQuote: totalValue === null ? null : formatDecimalString(totalValue, 6),
    modeledInitialValueQuote: modeledValue === null ? null : formatDecimalString(modeledValue, 6),
    feeTreatment: scenario.feeTreatment,
    results: [] as StrategyScenarioResult[], breakEven: [] as BreakEven[],
    recommendation: "INSUFFICIENT_DATA: Break-even and financial verdicts remain disabled until G3 validation.",
    toolRunIds, unresolvedData: ["Break-even and scenario verdicts remain unverified until G3."],
  };
  if (!fees) {
    return { ...baseReport, recommendation: "INSUFFICIENT_DATA: accrued fees are unknown. Select principal-only explicitly for an illustration.", unresolvedData: ["Accrued fees are unknown; an all-in comparison cannot be computed.", ...baseReport.unresolvedData] };
  }
  const costOf = (cost: ScenarioInput["cost"]["rebalance"]) => new Decimal(cost.gasQuote).add(cost.swapQuote).add(cost.otherQuote);
  const rebCost = costOf(scenario.cost.rebalance), exitCost = costOf(scenario.cost.exit);
  const quoteDecimals = norm.isToken1Quote ? snapshot.token1.decimals : snapshot.token0.decimals;
  let rebInventory, exitInventory;
  try {
    rebInventory = prepareInventory(principal, fees, norm.isToken1Quote, quoteDecimals, rebCost);
    exitInventory = prepareInventory(principal, fees, norm.isToken1Quote, quoteDecimals, exitCost);
  } catch (error) {
    if (error instanceof RangeGuardError && error.code === "INSUFFICIENT_DATA") return { ...baseReport, recommendation: error.message, unresolvedData: [error.message, ...baseReport.unresolvedData] };
    throw error;
  }
  const rebLower = getSqrtRatioAtTick(scenario.rebalanceTickLower), rebUpper = getSqrtRatioAtTick(scenario.rebalanceTickUpper);
  const ledger = rebalanceLedger(principal, fees, rebInventory.costs, rebInventory.balance, sqrt0, rebLower, rebUpper);
  const ledgerPair = (p: { amount0: bigint; amount1: bigint }) => ({ amount0Raw: p.amount0.toString(), amount1Raw: p.amount1.toString() });
  const publicLedger = { principal: ledgerPair(principal), fees: ledgerPair(fees), costs: ledgerPair(ledger.costs), swapIn: ledgerPair(ledger.swapIn), swapOut: ledgerPair(ledger.swapOut), minted: ledgerPair(ledger.minted), leftover: ledgerPair(ledger.leftover), liquidityRaw: ledger.liquidity.toString() };
  const exitLedger = { principal: ledgerPair(principal), fees: ledgerPair(fees), costs: ledgerPair(exitInventory.costs), swapIn: ledgerPair(zero), swapOut: ledgerPair(zero), minted: ledgerPair(zero), leftover: ledgerPair(exitInventory.balance), liquidityRaw: "0" };
  const rebPrincipalAtP0 = getPrincipalAmountsRaw(sqrt0, scenario.rebalanceTickLower, scenario.rebalanceTickUpper, ledger.liquidity.toString());
  const rebDeployed = valueAt({ amount0: rebPrincipalAtP0.amount0Raw, amount1: rebPrincipalAtP0.amount1Raw }, p0Quote);
  const holdLower = tickToCanonicalPrice(snapshot.tickLower, snapshot.token0.decimals, snapshot.token1.decimals);
  const holdUpper = tickToCanonicalPrice(snapshot.tickUpper, snapshot.token0.decimals, snapshot.token1.decimals);
  const rebLowerPrice = tickToCanonicalPrice(scenario.rebalanceTickLower, snapshot.token0.decimals, snapshot.token1.decimals);
  const rebUpperPrice = tickToCanonicalPrice(scenario.rebalanceTickUpper, snapshot.token0.decimals, snapshot.token1.decimals);
  const yieldRate = new Decimal(scenario.feeYieldBpsPerDay).div(10000).mul(scenario.horizonDays);
  const relativeEfficiency = new Decimal(scenario.relativeFeeEfficiency);
  const results: StrategyScenarioResult[] = [];
  const breakEven: BreakEven[] = [];
  for (const shockBps of scenario.shocksBps) {
    const factor = new Decimal(1).add(new Decimal(shockBps).div(10000));
    const sqrtTerminal = shockBps === 0 ? sqrt0 : BigInt(new Decimal(sqrt0.toString()).mul(factor.sqrt()).floor().toFixed(0));
    if (sqrtTerminal < getSqrtRatioAtTick(MIN_TICK) || sqrtTerminal >= getSqrtRatioAtTick(MAX_TICK)) throw new RangeGuardError("INVALID_INPUT", "Scenario price is outside supported tick bounds.", 400);
    const canonicalTerminal = sqrtPriceX96ToCanonicalPrice(sqrtTerminal, snapshot.token0.decimals, snapshot.token1.decimals);
    const quoteTerminal = norm.isToken1Quote ? canonicalTerminal : new Decimal(1).div(canonicalTerminal);
    const holdRaw = getPrincipalAmountsRaw(sqrtTerminal, snapshot.tickLower, snapshot.tickUpper, originalLiquidity.toString());
    const rebRaw = getPrincipalAmountsRaw(sqrtTerminal, scenario.rebalanceTickLower, scenario.rebalanceTickUpper, ledger.liquidity.toString());
    const hold = { amount0: holdRaw.amount0Raw, amount1: holdRaw.amount1Raw };
    const reb = { amount0: rebRaw.amount0Raw + ledger.leftover.amount0, amount1: rebRaw.amount1Raw + ledger.leftover.amount1 };
    const phiHold = computeLinearPathPhi(p0, canonicalTerminal, holdLower, holdUpper);
    const phiReb = computeLinearPathPhi(p0, canonicalTerminal, rebLowerPrice, rebUpperPrice);
    const assumptions = ["Price shock and linear price path are assumptions in canonical token1 per token0 units.", `Future fees use the assumed bps/day yield and relative efficiency k=${scenario.relativeFeeEfficiency}, without compounding.`, "Future fees are modeled in quote units at the initial reference valuation, with no subsequent price gain or loss.", scenario.feeTreatment === "principal_only" ? "Principal-only illustration: existing fee claims are deliberately excluded from every strategy." : "All strategies start with the same principal and known accrued fees."];
    const warnings = scenario.feeTreatment === "principal_only" ? ["Principal-only illustration; not an all-in wealth comparison."] : [];
    const makeResult = (strategy: StrategyScenarioResult["strategy"], amount: { amount0: bigint; amount1: bigint }, claims: { amount0: bigint; amount1: bigint }, future: Decimal, phi: Decimal, deployed: Decimal, costs: Decimal, extra: string[], rawLedger?: StrategyScenarioResult["ledger"]): StrategyScenarioResult => ({
      strategy, shockBps, terminalPriceQuote: formatDecimalString(quoteTerminal, 6),
      terminalAmount0: humanString(amount.amount0, 0), terminalAmount1: humanString(amount.amount1, 1),
      uncollectedFeeClaim0: scenario.feeTreatment === "principal_only" ? null : humanString(claims.amount0, 0),
      uncollectedFeeClaim1: scenario.feeTreatment === "principal_only" ? null : humanString(claims.amount1, 1),
      leftoverAmount0: strategy === "REBALANCE" ? humanString(ledger.leftover.amount0, 0) : "0",
      leftoverAmount1: strategy === "REBALANCE" ? humanString(ledger.leftover.amount1, 1) : "0",
      deployedValueAtP0Quote: formatDecimalString(deployed, 6), phiInRangeFraction: formatDecimalString(phi, 8),
      immediateCostQuote: formatDecimalString(costs, quoteDecimals), futureFeesQuote: formatDecimalString(future, 6),
      terminalNetWealthQuote: formatDecimalString(valueAt(amount, quoteTerminal).add(valueAt(claims, quoteTerminal)).add(future), 6),
      assumptions: [...assumptions, ...extra], warnings, ...(rawLedger ? { ledger: rawLedger } : {}),
    });
    results.push(
      makeResult("HOLD", hold, fees, yieldRate.mul(principalValue).mul(phiHold), phiHold, principalValue, new Decimal(0), ["Existing fee claims remain fixed and are not reinvested."]),
      makeResult("REBALANCE", reb, zero, yieldRate.mul(relativeEfficiency).mul(rebDeployed).mul(phiReb), phiReb, rebDeployed, human(norm.isToken1Quote ? ledger.costs.amount1 : ledger.costs.amount0, norm.isToken1Quote ? 1 : 0), ["Idealized spot swap at the initial pool price; received raw units round down. This is not an executable quote.", "All fixed assumed costs, including the swap cost, are paid in the quote token before the swap even if no swap is needed; mint rounds up and leftovers are retained."], publicLedger),
      makeResult("EXIT_TO_TOKENS", exitInventory.balance, zero, new Decimal(0), new Decimal(0), new Decimal(0), human(norm.isToken1Quote ? exitInventory.costs.amount1 : exitInventory.costs.amount0, norm.isToken1Quote ? 1 : 0), ["Withdrawn tokens and collected fees are held without a swap or future LP fees."], exitLedger),
    );
    const aTerm = valueAt(reb, quoteTerminal).sub(valueAt(hold, quoteTerminal).add(valueAt(fees, quoteTerminal)));
    const bTerm = new Decimal(scenario.horizonDays).div(10000).mul(relativeEfficiency.mul(rebDeployed).mul(phiReb).sub(principalValue.mul(phiHold)));
    breakEven.push(solveBreakEvenForShock(shockBps, aTerm, bTerm));
  }
  const principalOnly = scenario.feeTreatment === "principal_only";
  return {
    ...baseReport,
    status: known ? "CONDITIONAL" : "INSUFFICIENT_DATA",
    results,
    breakEven,
    recommendation: principalOnly
      ? "Principal-only illustration: existing fees are excluded. Each break-even result is conditional on the chosen scenario and assumptions; this is not an all-in verdict."
      : "CONDITIONAL: each break-even result depends on the chosen shock, assumed yield, k, costs and idealized swap; it is not a forecast or profitability guarantee.",
    unresolvedData: principalOnly ? ["Existing fee claims were excluded by explicit principal-only selection."] : [],
  };
}
