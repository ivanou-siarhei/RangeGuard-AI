import { z } from "zod";

export type DecimalString = string; // never float or scientific notation
export type StrategyName = "HOLD" | "REBALANCE" | "EXIT_TO_TOKENS";
export type DecisionStatus =
  | "CONDITIONAL"
  | "NO_CLEAR_WINNER"
  | "INSUFFICIENT_DATA";

export type ProvenanceSource =
  | "rpc"
  | "subgraph"
  | "uniswap_api"
  | "fixture"
  | "derived"
  | "assumption";

export type EpistemicCategory =
  | "observed"
  | "estimated"
  | "assumed"
  | "unknown";

export type Token = {
  address: `0x${string}`;
  symbol: string;
  decimals: number;
};

export type Provenance = {
  source: ProvenanceSource;
  blockNumber?: string;
  fetchedAt: string;
  verified: boolean;
  label?: string;
  field?: string;
  quality?: "observed" | "estimated" | "assumed" | "unknown";
};

export type PositionSnapshot = {
  snapshotId?: string;
  mode?: "verified_live" | "synthetic_fixture";
  label?: string;
  description?: string;
  chainId: number;
  positionManager: `0x${string}`;
  tokenId: string;
  poolId: `0x${string}`;
  blockNumber: string | null;
  blockHash?: `0x${string}` | null;
  blockTimestamp: string | null;
  token0: Token;
  token1: Token;
  fee: number;
  tickSpacing: number;
  hooks: `0x${string}`;
  tickLower: number;
  tickUpper: number;
  liquidityRaw: string;
  sqrtPriceX96: string;
  tickCurrent: number;
  principal0Raw: string;
  principal1Raw: string;
  uncollectedFees0Raw: string | null; // null = unavailable, never shown as zero
  uncollectedFees1Raw: string | null; // null = unavailable, never shown as zero
  referenceYield?: {
    poolFeeAprPct: DecimalString;
    poolFeeBpsPerDay: DecimalString;
    windowDays: number;
    source: string;
    note: string;
  } | null;
  provenance: Provenance[];
};

export type Cost = {
  gasQuote: DecimalString;
  swapQuote: DecimalString;
  otherQuote: DecimalString;
  source: "live_quote" | "user_assumption" | "zero_baseline";
  quotedAt?: string;
};

export type ScenarioInput = {
  horizonDays: number;
  shocksBps: number[];
  rebalanceTickLower: number;
  rebalanceTickUpper: number;
  feeYieldBpsPerDay: DecimalString; // 0 = principal-only baseline
  relativeFeeEfficiency?: DecimalString; // assumed k > 0, never inferred from width
  feeTreatment?: "include_known" | "principal_only";
  cost: {
    rebalance: Cost;
    exit: Cost;
  };
};

export type StrategyScenarioResult = {
  strategy: StrategyName;
  shockBps: number;
  terminalPriceQuote: DecimalString;
  terminalAmount0: DecimalString;
  terminalAmount1: DecimalString;
  uncollectedFeeClaim0: DecimalString | null;
  uncollectedFeeClaim1: DecimalString | null;
  leftoverAmount0: DecimalString;
  leftoverAmount1: DecimalString;
  deployedValueAtP0Quote: DecimalString;
  phiInRangeFraction: DecimalString;
  immediateCostQuote: DecimalString;
  futureFeesQuote: DecimalString;
  terminalNetWealthQuote: DecimalString;
  assumptions: string[];
  warnings: string[];
  ledger?: {
    principal: { amount0Raw: string; amount1Raw: string };
    fees: { amount0Raw: string; amount1Raw: string };
    costs: { amount0Raw: string; amount1Raw: string };
    swapIn: { amount0Raw: string; amount1Raw: string };
    swapOut: { amount0Raw: string; amount1Raw: string };
    minted: { amount0Raw: string; amount1Raw: string };
    leftover: { amount0Raw: string; amount1Raw: string };
    liquidityRaw: string;
  };
};

export type BreakEvenCase =
  | "ALWAYS"
  | "ABOVE_THRESHOLD"
  | "BELOW_THRESHOLD"
  | "NEVER"
  | "TIE";

export type BreakEven = {
  shockBps: number;
  case: BreakEvenCase;
  requiredYieldBpsPerDay: DecimalString | null;
  requiredAprPct: DecimalString | null;
  aTermQuote: DecimalString; // REBALANCE - HOLD terminal wealth at y=0
  bTermPerBpsDay: DecimalString; // H/10000 * (V0_R*phi_R - V0_H*phi_H)
  deltaAtBreakEvenQuote: DecimalString | null; // Verification at the returned threshold
  boundaryIsTie: boolean;
  verdictSummary: string;
};

export type ComparisonReport = {
  comparisonId?: string;
  snapshotId: string;
  scenarioId: string;
  status: DecisionStatus;
  canonicalPriceP0: DecimalString;
  displayPriceQuotePerBaseP0: DecimalString;
  baseSymbol: string;
  quoteSymbol: string;
  initialPrincipalQuote: DecimalString;
  initialAccruedFeesQuote: DecimalString | null;
  initialTotalWealthQuote: DecimalString | null;
  modeledInitialValueQuote: DecimalString | null;
  feeTreatment: "include_known" | "principal_only";
  results: StrategyScenarioResult[];
  breakEven: BreakEven[];
  referenceYield?: {
    poolFeeAprPct: DecimalString;
    poolFeeBpsPerDay?: DecimalString;
    windowDays: number;
    source: string;
    note: string;
  };
  recommendation: string;
  toolRunIds: string[];
  unresolvedData: string[];
};

export type RiskMetrics = {
  snapshotId: string;
  rangeState: "IN_RANGE" | "BELOW_RANGE" | "ABOVE_RANGE";
  currentPriceQuote: DecimalString;
  lowerPriceQuote: DecimalString;
  upperPriceQuote: DecimalString;
  distanceToLowerBps: DecimalString;
  distanceToUpperBps: DecimalString;
  distanceToEdgesBps: {
    lowerBps: DecimalString;
    upperBps: DecimalString;
  };
  composition: {
    amount0: DecimalString;
    amount1: DecimalString;
    value0Quote: DecimalString;
    value1Quote: DecimalString;
    pct0: DecimalString;
    pct1: DecimalString;
    uncollectedFees0: DecimalString | null;
    uncollectedFees1: DecimalString | null;
    uncollectedFeesQuote: DecimalString | null;
  };
  caveats: string[];
};

// 5 Stable Error Codes from Section 7 of v0.2 Spec
export type RangeGuardErrorCode =
  | "UNSUPPORTED_POOL"
  | "INVALID_INPUT"
  | "STALE_OR_INCONSISTENT_SNAPSHOT"
  | "DATA_UNAVAILABLE"
  | "AGENT_UNAVAILABLE"
  | "INSUFFICIENT_DATA"
  | "NOT_IMPLEMENTED";

export class RangeGuardError extends Error {
  public readonly code: RangeGuardErrorCode;
  public readonly httpStatus: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: RangeGuardErrorCode,
    message: string,
    httpStatus = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "RangeGuardError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

// Zod runtime validation schemas
export const DecimalStringSchema = z
  .string()
  .regex(
    /^-?\d+(\.\d+)?$/,
    "Must be a canonical decimal string without scientific notation"
  );

export const HexAddressSchema = z
  .string()
  .regex(/^0x[a-fA-F0-9]{40}$/, "Must be a valid 20-byte hex address") as z.ZodType<`0x${string}`>;

export const Bytes32Schema = z
  .string()
  .regex(/^0x[a-fA-F0-9]{64}$/, "Must be a valid 32-byte poolId hex") as z.ZodType<`0x${string}`>;

export const CostSchema = z.object({
  gasQuote: DecimalStringSchema.refine(v => !v.startsWith("-")),
  swapQuote: DecimalStringSchema.refine(v => !v.startsWith("-")),
  otherQuote: DecimalStringSchema.refine(v => !v.startsWith("-")),
  source: z.enum(["user_assumption", "zero_baseline"]),
  quotedAt: z.string().optional(),
}).refine(cost => cost.source !== "zero_baseline" || [cost.gasQuote, cost.swapQuote, cost.otherQuote].every(value => value.replace(/[.0]/g, "") === ""), {
  message: "A zero-baseline cost must have zero amounts.",
});

export const ScenarioInputSchema = z
  .object({
    horizonDays: z.number().positive().max(3650),
    shocksBps: z
      .array(z.number().min(-9900).max(50000))
      .min(1)
      .max(9),
    rebalanceTickLower: z.number().int().min(-887272).max(887272),
    rebalanceTickUpper: z.number().int().min(-887272).max(887272),
    feeYieldBpsPerDay: DecimalStringSchema.refine(v => !v.startsWith("-")),
    relativeFeeEfficiency: DecimalStringSchema.refine(v => !v.startsWith("-") && /[1-9]/.test(v), "Relative fee efficiency must be greater than zero").default("1"),
    feeTreatment: z.enum(["include_known", "principal_only"]).default("include_known"),
    cost: z.object({
      rebalance: CostSchema,
      exit: CostSchema,
    }),
  })
  .refine((data) => data.rebalanceTickLower < data.rebalanceTickUpper, {
    message: "rebalanceTickLower must be strictly less than rebalanceTickUpper",
    path: ["rebalanceTickLower"],
  })
  .refine((data) => new Set(data.shocksBps).size === data.shocksBps.length, {
    message: "Price shocks must be distinct",
    path: ["shocksBps"],
  });
