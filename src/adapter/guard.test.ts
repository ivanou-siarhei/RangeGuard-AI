import { describe, expect, it, vi } from "vitest";
import { DEMO_FIXTURES, fetchPositionSnapshot } from "./index";
import { RangeGuardError } from "@/core/types";
vi.mock("./live", () => ({ fetchVerifiedLivePosition: async () => { throw new RangeGuardError("DATA_UNAVAILABLE", "Simulated RPC failure", 503); } }));

describe("G0 fixture and live guards", () => {
  it("marks fixture provenance synthetic and unverified", () => {
    for (const fixture of DEMO_FIXTURES) {
      expect(fixture.mode).toBe("synthetic_fixture");
      expect(fixture.blockNumber).toBeNull()
      expect(fixture.blockTimestamp).toBeNull();
      expect(fixture.referenceYield).toBeNull();
      expect(fixture.provenance.every(p => !p.verified && p.source === "fixture")).toBe(true);
    }
  });
  it("rejects unknown fixture IDs", async () => {
    await expect(fetchPositionSnapshot({ chainId: 8453, tokenId: "999999", mode: "synthetic_fixture" })).rejects.toMatchObject({ code: "DATA_UNAVAILABLE" });
  });
  it("fails closed for live requests even for known and guardrail IDs", async () => {
    for (const tokenId of ["104218", "999003", "999999"]) {
      await expect(fetchPositionSnapshot({ chainId: 8453, tokenId, mode: "verified_live" })).rejects.toMatchObject({ code: "DATA_UNAVAILABLE" });
    }
  });
});
