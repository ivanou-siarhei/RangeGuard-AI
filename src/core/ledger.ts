import Decimal from "decimal.js";
import { RangeGuardError } from "./types";

const Q96 = 1n << 96n;
const Q192 = 1n << 192n;
const MAX_LIQUIDITY = (1n << 128n) - 1n;
type Pair = { amount0: bigint; amount1: bigint };
export type Ledger = {
  principal: Pair;
  fees: Pair;
  costs: Pair;
  swapIn: Pair;
  swapOut: Pair;
  minted: Pair;
  leftover: Pair;
  liquidity: bigint;
};

const divUp = (a: bigint, b: bigint) => (a + b - 1n) / b;
const delta0Up = (a: bigint, b: bigint, l: bigint) => divUp(divUp((l << 96n) * (b - a), b), a);
const delta1Up = (a: bigint, b: bigint, l: bigint) => divUp(l * (b - a), Q96);

/** Mint amounts use protocol round-up; liquidity-for-amounts uses v4 periphery round-down. */
export function mintAmounts(sqrt: bigint, lower: bigint, upper: bigint, liquidity: bigint): Pair {
  if (sqrt <= lower) return { amount0: delta0Up(lower, upper, liquidity), amount1: 0n };
  if (sqrt >= upper) return { amount0: 0n, amount1: delta1Up(lower, upper, liquidity) };
  return { amount0: delta0Up(sqrt, upper, liquidity), amount1: delta1Up(lower, sqrt, liquidity) };
}
function liquidity0(a: bigint, b: bigint, amount: bigint) { return amount * ((a * b) / Q96) / (b - a); }
function liquidity1(a: bigint, b: bigint, amount: bigint) { return amount * Q96 / (b - a); }
function maxLiquidity(sqrt: bigint, lower: bigint, upper: bigint, balance: Pair): bigint {
  let value = sqrt <= lower ? liquidity0(lower, upper, balance.amount0)
    : sqrt >= upper ? liquidity1(lower, upper, balance.amount1)
      : [liquidity0(sqrt, upper, balance.amount0), liquidity1(lower, sqrt, balance.amount1)].reduce((a, b) => a < b ? a : b);
  if (value > MAX_LIQUIDITY) value = MAX_LIQUIDITY;
  const fits = (l: bigint) => { const used = mintAmounts(sqrt, lower, upper, l); return used.amount0 <= balance.amount0 && used.amount1 <= balance.amount1; };
  if (fits(value)) return value;
  let lo = 0n, hi = value;
  while (lo < hi) { const mid = (lo + hi + 1n) / 2n; if (fits(mid)) lo = mid; else hi = mid - 1n; }
  return lo;
}

/** Costs are paid once from the quote token and rounded up to its smallest unit. */
export function prepareInventory(principal: Pair, fees: Pair, quoteIsToken1: boolean, quoteDecimals: number, costQuote: Decimal): { balance: Pair; costs: Pair } {
  const balance = { amount0: principal.amount0 + fees.amount0, amount1: principal.amount1 + fees.amount1 };
  const cost = BigInt(costQuote.mul(new Decimal(10).pow(quoteDecimals)).ceil().toFixed(0));
  const costs = quoteIsToken1 ? { amount0: 0n, amount1: cost } : { amount0: cost, amount1: 0n };
  if (balance.amount0 < costs.amount0 || balance.amount1 < costs.amount1) throw new RangeGuardError("INSUFFICIENT_DATA", "The assumed cost exceeds available quote-token inventory; no implicit conversion or external funding is modeled.", 422);
  return { balance: { amount0: balance.amount0 - costs.amount0, amount1: balance.amount1 - costs.amount1 }, costs };
}

/** Idealized spot exchange at the pinned raw pool price; received raw units round down. */
export function rebalanceLedger(principal: Pair, fees: Pair, costs: Pair, balance: Pair, sqrt: bigint, lower: bigint, upper: bigint): Ledger {
  const ratio = sqrt * sqrt;
  const exchange = (zeroForOne: boolean, amount: bigint): Pair => zeroForOne
    ? { amount0: balance.amount0 - amount, amount1: balance.amount1 + amount * ratio / Q192 }
    : { amount0: balance.amount0 + amount * Q192 / ratio, amount1: balance.amount1 - amount };
  let candidates: { zeroForOne: boolean; amount: bigint }[] = [{ zeroForOne: true, amount: 0n }];
  if (sqrt <= lower) candidates.push({ zeroForOne: false, amount: balance.amount1 });
  else if (sqrt >= upper) candidates.push({ zeroForOne: true, amount: balance.amount0 });
  else {
    const diff = (b: Pair) => liquidity0(sqrt, upper, b.amount0) - liquidity1(lower, sqrt, b.amount1);
    const zeroForOne = diff(balance) > 0n;
    let lo = 0n, hi = zeroForOne ? balance.amount0 : balance.amount1;
    while (lo < hi) {
      const mid = (lo + hi) / 2n;
      const d = diff(exchange(zeroForOne, mid));
      if (zeroForOne ? d <= 0n : d >= 0n) hi = mid; else lo = mid + 1n;
    }
    candidates.push({ zeroForOne, amount: lo });
    if (lo > 0n) candidates.push({ zeroForOne, amount: lo - 1n });
  }
  let best = candidates[0], after = balance, liquidity = maxLiquidity(sqrt, lower, upper, balance);
  for (const candidate of candidates.slice(1)) {
    const output = candidate.zeroForOne ? candidate.amount * ratio / Q192 : candidate.amount * Q192 / ratio;
    if (candidate.amount > 0n && output === 0n) continue;
    const next = exchange(candidate.zeroForOne, candidate.amount);
    const nextLiquidity = maxLiquidity(sqrt, lower, upper, next);
    if (nextLiquidity > liquidity) { best = candidate; after = next; liquidity = nextLiquidity; }
  }
  const swapIn = best.zeroForOne ? { amount0: best.amount, amount1: 0n } : { amount0: 0n, amount1: best.amount };
  const swapOut = best.zeroForOne ? { amount0: 0n, amount1: best.amount * ratio / Q192 } : { amount0: best.amount * Q192 / ratio, amount1: 0n };
  const minted = mintAmounts(sqrt, lower, upper, liquidity);
  const leftover = { amount0: after.amount0 - minted.amount0, amount1: after.amount1 - minted.amount1 };
  if (leftover.amount0 < 0n || leftover.amount1 < 0n) throw new RangeGuardError("INSUFFICIENT_DATA", "Mint exceeds available token inventory.", 422);
  return { principal, fees, costs, swapIn, swapOut, minted, leftover, liquidity };
}
