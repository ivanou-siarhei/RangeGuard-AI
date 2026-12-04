import { describe, expect, it } from "vitest";
import { createPublicClient, http } from "viem";
import { base } from "viem/chains";
import { fetchVerifiedLivePosition } from "./live";

describe.skipIf(process.env.RANGEGUARD_REQUESTED_LIVE_TEST !== "1")("requested Base position", () => {
  it("cross-checks the pinned position and fees on two RPCs", async () => {
    const a = createPublicClient({ chain: base, transport: http("https://base-rpc.publicnode.com", { timeout: 10000, retryCount: 0 }) });
    const b = createPublicClient({ chain: base, transport: http("https://mainnet.base.org", { timeout: 10000, retryCount: 0 }) });
    const block = process.env.RANGEGUARD_BLOCK_NUMBER ? await a.getBlock({ blockNumber: BigInt(process.env.RANGEGUARD_BLOCK_NUMBER) }) : await a.getBlock({ blockTag: "finalized" });
    const pin = (c: typeof a) => ({ ...c, getBlock: ((v: { blockNumber?: bigint }) => c.getBlock({ blockNumber: v.blockNumber ?? block.number })) as typeof c.getBlock });
    const [x,y] = await Promise.all([fetchVerifiedLivePosition("3263046", pin(a)), fetchVerifiedLivePosition("3263046", pin(b))]);
    expect(y.blockHash).toBe(x.blockHash);
    expect([y.poolId,y.liquidityRaw,y.principal0Raw,y.principal1Raw,y.uncollectedFees0Raw,y.uncollectedFees1Raw]).toEqual([x.poolId,x.liquidityRaw,x.principal0Raw,x.principal1Raw,x.uncollectedFees0Raw,x.uncollectedFees1Raw]);
    expect(x.uncollectedFees0Raw).not.toBeNull();
    expect(x.uncollectedFees1Raw).not.toBeNull();
    console.log(JSON.stringify({ blockNumber:x.blockNumber, blockHash:x.blockHash, poolId:x.poolId, fee:x.fee, tickSpacing:x.tickSpacing, tickCurrent:x.tickCurrent, tickLower:x.tickLower, tickUpper:x.tickUpper, sqrtPriceX96:x.sqrtPriceX96, liquidityRaw:x.liquidityRaw, principal0Raw:x.principal0Raw, principal1Raw:x.principal1Raw, fees0Raw:x.uncollectedFees0Raw, fees1Raw:x.uncollectedFees1Raw }));
  }, 45000);
});
