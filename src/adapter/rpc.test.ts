import { describe, expect, it, vi } from "vitest";
import { diagnoseBaseRpc } from "./live";

const block = { number: 123n, hash: `0x${"ab".repeat(32)}` };
type Client = NonNullable<Parameters<typeof diagnoseBaseRpc>[0]>;
const client = (chain: () => Promise<number>, getBlock: () => Promise<unknown>) => ({ getChainId: vi.fn(chain), getBlock: vi.fn(getBlock) }) as unknown as Client;

describe("Base RPC diagnostic", () => {
  it("reports finalized connectivity without claiming position validation", async () => {
    expect(await diagnoseBaseRpc(client(async () => 8453, async () => block))).toMatchObject({ ok: true, stage: "finalized_block", blockNumber: "123", message: expect.stringContaining("Position reads have not been tested") });
  });
  it("reports the wrong chain without fetching a block", async () => {
    const rpc = client(async () => 1, async () => block);
    expect(await diagnoseBaseRpc(rpc)).toMatchObject({ ok: false, stage: "wrong_chain" });
    expect(rpc.getBlock).not.toHaveBeenCalled();
  });
  it("does not leak provider errors or credentials", async () => {
    const result = await diagnoseBaseRpc(client(async () => { throw new Error("https://rpc.example/secret-key"); }, async () => block));
    expect(result).toMatchObject({ ok: false, stage: "chain_id" });
    expect(JSON.stringify(result)).not.toContain("secret-key");
  });
  it.each([null, { number: null, hash: block.hash }, { ...block, hash: null }])("rejects missing finalized block metadata", async (value) => {
    expect(await diagnoseBaseRpc(client(async () => 8453, async () => value))).toMatchObject({ ok: false, stage: "finalized_block" });
  });
  it("reports finalized block failures without provider details", async () => {
    const result = await diagnoseBaseRpc(client(async () => 8453, async () => { throw new Error("private-token"); }));
    expect(result).toMatchObject({ ok: false, stage: "finalized_block" });
    expect(JSON.stringify(result)).not.toContain("private-token");
  });
});
