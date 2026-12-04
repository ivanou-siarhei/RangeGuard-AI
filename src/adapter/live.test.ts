import { describe, expect, it, vi } from "vitest";
import { fetchVerifiedLivePosition } from "./live";

const pool = { currency0: "0x4200000000000000000000000000000000000006", currency1: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", fee: 500, tickSpacing: 10, hooks: "0x0000000000000000000000000000000000000000" };
const manager = "0x498581ff718922c3f8e6a244956af099b2652b2b";
const block = { number: 64240270n, hash: `0x${"ab".repeat(32)}`, timestamp: 1796038411n };
const info = 65223571353983314542656985172136652716739627591744811075320505451561863412736n;
const liquidity = 21932717460512n;
function makeMock(opts: { failPosition?: boolean; mismatch?: boolean; hook?: boolean; reorg?: boolean; feesAvailable?: boolean } = {}) {
  const reads: { blockNumber?: bigint; functionName?: string }[] = [];
  const client = {
    getChainId: vi.fn(async () => 8453),
    getBlock: vi.fn(async (v: { blockNumber?: bigint }) => v.blockNumber && opts.reorg ? { ...block, hash: `0x${"cd".repeat(32)}` } : block),
    getBytecode: vi.fn(async (v: { blockNumber?: bigint }) => { reads.push(v); return "0x1234"; }),
    readContract: vi.fn(async (v: { blockNumber?: bigint; functionName: string; address: string }) => {
      reads.push(v);
      if (v.functionName === "poolManager") return manager;
      if (v.functionName === "ownerOf") return "0xdcff496a5b66c3a6b11dae71fbdd94b4a5c94287";
      if (v.functionName === "getPoolAndPositionInfo") {
        if (opts.failPosition) throw new Error("upstream failed");
        return [{ ...pool, hooks: opts.hook ? "0x0000000000000000000000000000000000000001" : pool.hooks }, info];
      }
      if (v.functionName === "getPositionLiquidity") return liquidity;
      if (v.functionName === "getPositionInfo") return [opts.mismatch ? liquidity + 1n : liquidity, 0n, 0n];
      if (v.functionName === "getFeeGrowthInside" && opts.feesAvailable) return [1n << 128n, 1n << 127n];
      if (v.functionName === "getSlot0") return [3230209969646171222445789n, -202161, 512125, 500];
      if (v.functionName === "decimals") return v.address.toLowerCase() === pool.currency0 ? 18 : 6;
      if (v.functionName === "symbol") return v.address.toLowerCase() === pool.currency0 ? "WETH" : "USDC";
      throw new Error("unexpected read");
    }),
  };
  return { client: client as unknown as NonNullable<Parameters<typeof fetchVerifiedLivePosition>[1]>, reads };
}

describe("verified live position guards", () => {
  it("pins all protocol reads and retains unknown fees", async () => {
    const { client, reads } = makeMock();
    const snapshot = await fetchVerifiedLivePosition("3261515", client);
    expect(snapshot).toMatchObject({ mode: "verified_live", tokenId: "3261515", blockNumber: "64240270", tickLower: -202500, tickUpper: -201900, liquidityRaw: "21932717460512", uncollectedFees0Raw: null, uncollectedFees1Raw: null });
    expect(snapshot.principal0Raw).toBe("6971802402473207");
    expect(snapshot.principal1Raw).toBe("15032630");
    expect(snapshot.poolId).toBe("0x90333bb05c258fe0dddb2840ef66f1a05165aa7dac6815d24e807cc6ebd943a0");
    expect(reads.length).toBeGreaterThan(10);
    expect(reads.every(r => r.blockNumber === block.number)).toBe(true);
    expect(snapshot.provenance.every(p => p.source !== "fixture")).toBe(true);
  });
  it("calculates fee growth from reads pinned to the same block", async () => {
    const { client, reads } = makeMock({ feesAvailable: true });
    const snapshot = await fetchVerifiedLivePosition("3261515", client);
    expect(snapshot.uncollectedFees0Raw).toBe(liquidity.toString());
    expect(snapshot.uncollectedFees1Raw).toBe((liquidity / 2n).toString());
    expect(reads.every(r => r.blockNumber === block.number)).toBe(true);
  });
  it("rejects a reused snapshot when the block hash differs", async () => {
    const { client } = makeMock({ feesAvailable: true });
    await expect(fetchVerifiedLivePosition("3261515", client, { blockNumber: block.number, blockHash: `0x${"ff".repeat(32)}` })).rejects.toMatchObject({ code: "STALE_OR_INCONSISTENT_SNAPSHOT" });
  });
  it("reuses the requested finalized block and verifies its hash", async () => {
    const { client } = makeMock({ feesAvailable: true });
    const snapshot = await fetchVerifiedLivePosition("3261515", client, { blockNumber: block.number, blockHash: block.hash as `0x${string}` });
    expect(snapshot.blockNumber).toBe(block.number.toString());
    expect(snapshot.blockHash).toBe(block.hash);
  });
  it.each([
    [{ failPosition: true }, "DATA_UNAVAILABLE"],
    [{ mismatch: true }, "STALE_OR_INCONSISTENT_SNAPSHOT"],
    [{ reorg: true }, "STALE_OR_INCONSISTENT_SNAPSHOT"],
    [{ hook: true }, "UNSUPPORTED_POOL"],
  ] as const)("fails closed for %j", async (opts, code) => {
    const { client } = makeMock(opts);
    await expect(fetchVerifiedLivePosition("3261515", client)).rejects.toMatchObject({ code });
  });
});
