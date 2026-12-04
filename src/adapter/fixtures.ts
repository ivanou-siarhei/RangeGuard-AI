import {
  getPrincipalAmountsRaw,
   getSqrtRatioAtTick,
  validateSnapshotConstraints,
  ZERO_ADDRESS,
} from "@/core/math";
import { PositionSnapshot, RangeGuardError } from "@/core/types";

export const BASE_CHAIN_ID = 8453;
export const UNISWAP_V4_POSITION_MANAGER_BASE =
  "0x7c5f5a4bbd8fd63184577525326123b519429bdc" as const;
export const UNISWAP_V4_STATE_VIEW_BASE =
  "0xa3c0c9b65bad0b08107aa264b0f3db444b867a71" as const;

function buildSyntheticFixtureSnapshot(params: {
  snapshotId: string;
  label: string;
  description: string;
  tokenId: string;
  poolId: `0x${string}`;
  fee: number;
  tickSpacing: number;
  hooks: `0x${string}`;
  tickLower: number;
  tickUpper: number;
  liquidityRaw: string;
  tickCurrent: number;
  uncollectedFees0Raw: string | null;
  uncollectedFees1Raw: string | null;
  includeReferenceYield: boolean;
  token0Symbol?: string;
}): PositionSnapshot {
  const sqrtPriceX96 = getSqrtRatioAtTick(params.tickCurrent).toString();
  const { amount0Raw, amount1Raw } = getPrincipalAmountsRaw(
    sqrtPriceX96,
    params.tickLower,
    params.tickUpper,
    params.liquidityRaw
  );

  return {
    snapshotId: params.snapshotId,
    mode: "synthetic_fixture",
    label: params.label,
    description: params.description,
    chainId: BASE_CHAIN_ID,
    positionManager: UNISWAP_V4_POSITION_MANAGER_BASE,
    tokenId: params.tokenId,
    poolId: params.poolId,
    blockNumber: null,
    blockTimestamp: null,
    token0: {
      address: "0x4200000000000000000000000000000000000006",
      symbol: params.token0Symbol ?? "WETH",
      decimals: 18,
    },
    token1: {
      address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      symbol: "USDC",
      decimals: 6,
    },
    fee: params.fee,
    tickSpacing: params.tickSpacing,
    hooks: params.hooks,
    tickLower: params.tickLower,
    tickUpper: params.tickUpper,
    liquidityRaw: params.liquidityRaw,
    sqrtPriceX96,
    tickCurrent: params.tickCurrent,
    principal0Raw: amount0Raw.toString(),
    principal1Raw: amount1Raw.toString(),
    uncollectedFees0Raw: params.uncollectedFees0Raw,
    uncollectedFees1Raw: params.uncollectedFees1Raw,
    referenceYield: null,
    provenance: [{ source: "fixture", fetchedAt: "synthetic", verified: false,
      label: "Synthetic fixture; no on-chain block or position has been verified" }],
  };
}

export const DEMO_FIXTURES: PositionSnapshot[] = [
  buildSyntheticFixtureSnapshot({
    snapshotId: "fixture-base-8453-104218",
    label: "WETH/USDC 0.05% · In-Range Active (#104218)",
    description:
      "Synthetic in-range example with assumed accrued fees.",
    tokenId: "104218",
    poolId:
      "0x4f8b92a1e5c4d7a0c3e8b9f1a2d4c6e8f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5",
    fee: 500,
    tickSpacing: 10,
    hooks: ZERO_ADDRESS as `0x${string}`,
    tickLower: -196200,
    tickUpper: -194000,
    liquidityRaw: "18500000000000000",
    tickCurrent: -195120,
    uncollectedFees0Raw: "14200000000000000", // 0.0142 WETH
    uncollectedFees1Raw: "48500000", // 48.50 USDC
    includeReferenceYield: true,
  }),
  buildSyntheticFixtureSnapshot({
    snapshotId: "fixture-base-8453-108904",
    label: "WETH/USDC 0.05% · Out-of-Range Above (#108904)",
    description:
      "Out-of-range position where WETH rallied above tickUpper (-195400); 100% converted to USDC and currently earning 0 fee yield unless rebalanced or price reverts.",
    tokenId: "108904",
    poolId:
      "0x4f8b92a1e5c4d7a0c3e8b9f1a2d4c6e8f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5",
    fee: 500,
    tickSpacing: 10,
    hooks: ZERO_ADDRESS as `0x${string}`,
    tickLower: -197200,
    tickUpper: -195400,
    liquidityRaw: "22400000000000000",
    tickCurrent: -195120,
    uncollectedFees0Raw: "8900000000000000", // 0.0089 WETH
    uncollectedFees1Raw: "64120000", // 64.12 USDC
    includeReferenceYield: true,
  }),
  buildSyntheticFixtureSnapshot({
    snapshotId: "fixture-base-8453-112055",
    label: "WETH/USDC 0.30% · Accrued Fees Unavailable (#112055)",
    description:
      "Position near lower tick edge where fee-growth delta is unavailable (null). Demonstrates honest INSUFFICIENT_DATA / null-vs-zero semantics.",
    tokenId: "112055",
    poolId:
      "0x9a1c44e2b8d7f0a3c6e9b2d5f8a1c4e7b0d3f6a9c2e5b8d1f4a7c0e3b6d9f2a5",
    fee: 3000,
    tickSpacing: 60,
    hooks: ZERO_ADDRESS as `0x${string}`,
    tickLower: -195480,
    tickUpper: -193800,
    liquidityRaw: "15200000000000000",
    tickCurrent: -195120,
    uncollectedFees0Raw: null,
    uncollectedFees1Raw: null,
    includeReferenceYield: false,
  }),
];

