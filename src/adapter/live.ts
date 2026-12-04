import { createPublicClient, encodeAbiParameters, http, keccak256, parseAbi, toHex } from "viem";
import { base } from "viem/chains";
import { getPrincipalAmountsRaw, getSqrtRatioAtTick, validateSnapshotConstraints, ZERO_ADDRESS } from "@/core/math";
import { calculateUncollectedFeeRaw } from "@/core/fees";
import { PositionSnapshot, RangeGuardError } from "@/core/types";
import { UNISWAP_V4_POSITION_MANAGER_BASE as PM, UNISWAP_V4_STATE_VIEW_BASE as SV } from "./fixtures";

// Uniswap v4 deployment and interfaces: see README links. All reads are pinned below.
const POOL_MANAGER = "0x498581ff718922c3f8e6a244956af099b2652b2b" as const;
const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const positionAbi = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function poolManager() view returns (address)",
  "function getPoolAndPositionInfo(uint256) view returns ((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks),uint256)",
  "function getPositionLiquidity(uint256) view returns (uint128)",
]);
const stateAbi = parseAbi([
  "function poolManager() view returns (address)",
  "function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)",
  "function getPositionInfo(bytes32,address,int24,int24,bytes32) view returns (uint128,uint256,uint256)",
  "function getFeeGrowthInside(bytes32,int24,int24) view returns (uint256,uint256)",
]);
const tokenAbi = parseAbi(["function decimals() view returns (uint8)", "function symbol() view returns (string)"]);
const poolTypes = [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }] as const;
const int24 = (n: bigint) => Number(BigInt.asIntN(24, n));

const makeClient = () => createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL || "https://mainnet.base.org", { timeout: 10000, retryCount: 0 }) });
// Connectivity is not proof that a particular position or protocol read works.
export async function diagnoseBaseRpc(client: Pick<ReturnType<typeof makeClient>, "getChainId" | "getBlock"> = makeClient()) {
  let chainId: number;
  try { chainId = await client.getChainId(); }
  catch { return { ok: false as const, stage: "chain_id" as const, message: "Base RPC did not answer the chain ID request." }; }
  if (chainId !== base.id) return { ok: false as const, stage: "wrong_chain" as const, message: "RPC is not connected to Base mainnet." };
  try {
    const block = await client.getBlock({ blockTag: "finalized" });
    if (block.number === null || !block.hash) throw new Error("Missing finalized block metadata");
    return { ok: true as const, stage: "finalized_block" as const, chainId, blockNumber: block.number.toString(), message: "Base RPC returned finalized block metadata. Position reads have not been tested." };
  } catch { return { ok: false as const, stage: "finalized_block" as const, message: "Base RPC could not provide finalized block metadata." }; }
}
export async function fetchVerifiedLivePosition(tokenId: string, suppliedClient?: ReturnType<typeof makeClient>, pin?: { blockNumber: bigint; blockHash: `0x${string}` }): Promise<PositionSnapshot> {
  try {
    const id = BigInt(tokenId);
    if (id <= 0n || id >= (1n << 256n)) throw new RangeGuardError("INVALID_INPUT", "Token ID must be a positive uint256.", 400);
    const client = suppliedClient ?? makeClient();
    if (await client.getChainId() !== base.id) throw new RangeGuardError("DATA_UNAVAILABLE", "RPC is not connected to Base mainnet.", 503);
    const finalized = await client.getBlock({ blockTag: "finalized" });
    if (pin && (finalized.number === null || pin.blockNumber > finalized.number)) throw new RangeGuardError("STALE_OR_INCONSISTENT_SNAPSHOT", "Requested block is not finalized.", 409);
    const block = pin ? await client.getBlock({ blockNumber: pin.blockNumber }) : finalized;
    if (block.number === null || !block.hash) throw new RangeGuardError("DATA_UNAVAILABLE", "Finalized block metadata is unavailable.", 503);
    if (pin && block.hash.toLowerCase() !== pin.blockHash.toLowerCase()) throw new RangeGuardError("STALE_OR_INCONSISTENT_SNAPSHOT", "Requested block hash does not match the RPC.", 409);
    const blockNumber = block.number;
    const [pmCode, svCode, poolCode, pmPoolManager, svPoolManager, owner, position, liquidity] = await Promise.all([
      client.getBytecode({ address: PM, blockNumber }), client.getBytecode({ address: SV, blockNumber }), client.getBytecode({ address: POOL_MANAGER, blockNumber }),
      client.readContract({ address: PM, abi: positionAbi, functionName: "poolManager", blockNumber }),
      client.readContract({ address: SV, abi: stateAbi, functionName: "poolManager", blockNumber }),
      client.readContract({ address: PM, abi: positionAbi, functionName: "ownerOf", args: [id], blockNumber }),
      client.readContract({ address: PM, abi: positionAbi, functionName: "getPoolAndPositionInfo", args: [id], blockNumber }),
      client.readContract({ address: PM, abi: positionAbi, functionName: "getPositionLiquidity", args: [id], blockNumber }),
    ]);
    if (!pmCode || pmCode === "0x" || !svCode || svCode === "0x" || !poolCode || poolCode === "0x" || pmPoolManager.toLowerCase() !== POOL_MANAGER || svPoolManager.toLowerCase() !== POOL_MANAGER || owner.toLowerCase() === ZERO_ADDRESS) {
      throw new RangeGuardError("DATA_UNAVAILABLE", "Required protocol deployment or position ownership could not be validated.", 503);
    }
    const [key, info] = position;
    if (key.currency0.toLowerCase() !== WETH || key.currency1.toLowerCase() !== USDC || key.hooks.toLowerCase() !== ZERO_ADDRESS || key.fee > 1_000_000 || key.tickSpacing <= 0 || key.tickSpacing > 32767) {
      throw new RangeGuardError("UNSUPPORTED_POOL", "Only standard static-fee Base WETH/USDC ERC-20 pools without hooks are supported.", 422);
    }
    const tickLower = int24(info >> 8n), tickUpper = int24(info >> 32n);
    if (tickLower < -887272 || tickUpper > 887272 || tickLower >= tickUpper || tickLower % key.tickSpacing !== 0 || tickUpper % key.tickSpacing !== 0 || liquidity === 0n) {
      throw new RangeGuardError("UNSUPPORTED_POOL", "Position range or liquidity is unsupported.", 422);
    }
    const poolId = keccak256(encodeAbiParameters(poolTypes, [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
    if ((info >> 56n) !== (BigInt(poolId) >> 56n)) throw new RangeGuardError("STALE_OR_INCONSISTENT_SNAPSHOT", "Position and pool key do not match.", 409);
    const [slot, statePosition, decimals0, decimals1, symbol0, symbol1, token0Code, token1Code] = await Promise.all([
      client.readContract({ address: SV, abi: stateAbi, functionName: "getSlot0", args: [poolId], blockNumber }),
      client.readContract({ address: SV, abi: stateAbi, functionName: "getPositionInfo", args: [poolId, PM, tickLower, tickUpper, toHex(id, { size: 32 })], blockNumber }),
      client.readContract({ address: key.currency0, abi: tokenAbi, functionName: "decimals", blockNumber }),
      client.readContract({ address: key.currency1, abi: tokenAbi, functionName: "decimals", blockNumber }),
      client.readContract({ address: key.currency0, abi: tokenAbi, functionName: "symbol", blockNumber }),
      client.readContract({ address: key.currency1, abi: tokenAbi, functionName: "symbol", blockNumber }),
      client.getBytecode({ address: key.currency0, blockNumber }), client.getBytecode({ address: key.currency1, blockNumber }),
    ]);
    const [sqrtPriceX96, tickCurrent, , lpFee] = slot;
    if (statePosition[0] !== liquidity || !token0Code || token0Code === "0x" || !token1Code || token1Code === "0x" || decimals0 !== 18 || decimals1 !== 6 || symbol0 !== "WETH" || symbol1 !== "USDC" || lpFee !== key.fee || sqrtPriceX96 === 0n || tickCurrent < -887272 || tickCurrent >= 887272 || sqrtPriceX96 < getSqrtRatioAtTick(tickCurrent) || sqrtPriceX96 > getSqrtRatioAtTick(tickCurrent + 1)) {
      throw new RangeGuardError("STALE_OR_INCONSISTENT_SNAPSHOT", "Pool state, liquidity, or token metadata failed validation.", 409);
    }
    let fees: [bigint, bigint] | null = null;
    try {
      const growth = await client.readContract({ address: SV, abi: stateAbi, functionName: "getFeeGrowthInside", args: [poolId, tickLower, tickUpper], blockNumber });
      fees = [calculateUncollectedFeeRaw(growth[0], statePosition[1], liquidity), calculateUncollectedFeeRaw(growth[1], statePosition[2], liquidity)];
    } catch {
      // The position remains useful, but missing or invalid fee inputs stay unknown.
    }
    const blockAgain = await client.getBlock({ blockNumber });
    if (blockAgain.hash !== block.hash) throw new RangeGuardError("STALE_OR_INCONSISTENT_SNAPSHOT", "Pinned block hash changed during reads.", 409);
    const { amount0Raw, amount1Raw } = getPrincipalAmountsRaw(sqrtPriceX96.toString(), tickLower, tickUpper, liquidity.toString());
    const timestamp = new Date(Number(block.timestamp) * 1000).toISOString();
    const fetchedAt = new Date().toISOString();
    const source = (field: string, label: string) => ({ source: "rpc" as const, blockNumber: blockNumber.toString(), fetchedAt, verified: true, field, quality: "observed" as const, label });
    const snapshot: PositionSnapshot = {
      snapshotId: `live-base-${id}-${blockNumber}`, mode: "verified_live", label: `Verified live Base position #${id}`,
      description: fees ? "Pinned protocol reads with accrued fees derived from fee growth." : "Pinned protocol reads; accrued fees are unavailable.",
      chainId: base.id, positionManager: PM, tokenId: id.toString(), poolId, blockNumber: blockNumber.toString(), blockHash: block.hash, blockTimestamp: timestamp,
      token0: { address: key.currency0, symbol: symbol0, decimals: decimals0 }, token1: { address: key.currency1, symbol: symbol1, decimals: decimals1 },
      fee: key.fee, tickSpacing: key.tickSpacing, hooks: key.hooks, tickLower, tickUpper, tickCurrent,
      liquidityRaw: liquidity.toString(), sqrtPriceX96: sqrtPriceX96.toString(), principal0Raw: amount0Raw.toString(), principal1Raw: amount1Raw.toString(),
      uncollectedFees0Raw: fees?.[0].toString() ?? null, uncollectedFees1Raw: fees?.[1].toString() ?? null, referenceYield: null,
      provenance: [
        ...["positionManager", "tokenId", "fee", "tickSpacing", "hooks", "tickLower", "tickUpper", "liquidityRaw"].map(field => source(field, "PositionManager and validated PoolKey")),
        ...["chainId", "blockNumber", "blockHash", "blockTimestamp"].map(field => source(field, "Pinned Base RPC metadata")),
        { source: "derived" as const, blockNumber: blockNumber.toString(), fetchedAt, verified: false, field: "poolId", quality: "estimated" as const, label: "Deterministic hash of the pinned PoolKey, validated against PositionInfo" },
        ...["sqrtPriceX96", "tickCurrent"].map(field => source(field, "StateView slot0")),
        ...["token0", "token1"].map(field => source(field, "Pinned ERC-20 metadata")),
        ...["principal0Raw", "principal1Raw"].map(field => ({ source: "derived" as const, blockNumber: blockNumber.toString(), fetchedAt, verified: false, field, quality: "estimated" as const, label: "Derived locally; reference SDK vectors tested, not separately verified per snapshot" })),
        ...["uncollectedFees0Raw", "uncollectedFees1Raw"].map(field => ({ source: fees ? "derived" as const : "assumption" as const, blockNumber: blockNumber.toString(), fetchedAt, verified: false, field, quality: fees ? "estimated" as const : "unknown" as const, label: fees ? "Derived from pinned StateView position and inside fee growth, rounded down" : "Fee growth read or calculation unavailable" })),
      ],
    };
    validateSnapshotConstraints(snapshot);
    return snapshot;
  } catch (error) {
    if (error instanceof RangeGuardError) throw error;
    throw new RangeGuardError("DATA_UNAVAILABLE", "Required pinned Base protocol reads failed. No fixture data was substituted.", 503);
  }
}
