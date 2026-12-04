import { describe, expect, it } from "vitest";
import { createPublicClient, http } from "viem";
import { base } from "viem/chains";
import { fetchVerifiedLivePosition } from "./live";

// Deliberately opt-in: this is a real external-network test, not offline CI.
describe.skipIf(process.env.RANGEGUARD_LIVE_TEST !== "1")("Base live position integration", () => {
  it("cross-checks a public standard position using two RPCs at the same finalized block", async () => {
    const a = createPublicClient({ chain: base, transport: http("https://base-rpc.publicnode.com", { timeout: 10000 }) });
    const b = createPublicClient({ chain: base, transport: http("https://mainnet.base.org", { timeout: 10000 }) });
    const fixedBlock = await a.getBlock({ blockNumber: 64240270n });
    const pin = (client: typeof a) => ({ ...client, getBlock: ((args: { blockTag?: string; blockNumber?: bigint }) => client.getBlock({ blockNumber: args.blockNumber ?? fixedBlock.number })) as typeof client.getBlock });
    const [first, second] = await Promise.all([fetchVerifiedLivePosition("3261515", pin(a)), fetchVerifiedLivePosition("3261515", pin(b))]);
    const comparable = (snapshot: typeof first) => ({ ...snapshot, provenance: snapshot.provenance.map(({ fetchedAt: _fetchedAt, ...rest }) => rest) });
    expect(comparable(first)).toEqual(comparable(second));
    expect(first.blockNumber).toBe(fixedBlock.number.toString());
    expect(first.poolId).toBe("0x90333bb05c258fe0dddb2840ef66f1a05165aa7dac6815d24e807cc6ebd943a0");
    expect(first.uncollectedFees0Raw).not.toBeNull();
    expect(first.uncollectedFees1Raw).not.toBeNull();
    // Independently generated once with @uniswap/v4-sdk 2.4.7 / sdk-core 7.22.0.
    // SDK Position.amount0/amount1 use burn rounding (floor) in raw token units.
    expect(first.principal0Raw).toBe("6971802402473207");
    expect(first.principal1Raw).toBe("15032630");
    console.log(`Live Base tokenId 3261515 at previously finalized block ${fixedBlock.number}; two RPCs agree with the recorded SDK vector.`);
  }, 45000);
});
