import { validateSnapshotConstraints } from "@/core/math";
import { PositionSnapshot, RangeGuardError } from "@/core/types";
import { BASE_CHAIN_ID, DEMO_FIXTURES } from "./fixtures";
export { BASE_CHAIN_ID, DEMO_FIXTURES, UNISWAP_V4_POSITION_MANAGER_BASE, UNISWAP_V4_STATE_VIEW_BASE } from "./fixtures";

/**
 * Retrieves a fixture or live position snapshot by chainId + tokenId + mode.
 * Never silently falls back from live to fixture.
 */
export async function fetchPositionSnapshot(params: {
  chainId: number;
  tokenId: string;
  mode: "verified_live" | "synthetic_fixture";
  blockNumber?: string;
  blockHash?: `0x${string}`;
}): Promise<PositionSnapshot> {
  const { chainId, tokenId, mode } = params;

  if (chainId !== BASE_CHAIN_ID) {
    throw new RangeGuardError(
      "UNSUPPORTED_POOL",
      `RangeGuard v0.2 supports Base mainnet (chainId ${BASE_CHAIN_ID}) only. Requested chainId: ${chainId}.`,
      422,
      { chainId }
    );
  }

  if (!tokenId || !/^\d+$/.test(tokenId.trim())) {
    throw new RangeGuardError(
      "INVALID_INPUT",
      `Invalid PositionManager tokenId "${tokenId}". Must be a positive integer string.`,
      400,
      { tokenId }
    );
  }

  const cleanTokenId = tokenId.trim();

  if (mode === "verified_live") {
    const { fetchVerifiedLivePosition } = await import("./live");
    if ((params.blockNumber === undefined) !== (params.blockHash === undefined)) throw new RangeGuardError("INVALID_INPUT", "Both block number and hash are required.", 400);
    return fetchVerifiedLivePosition(cleanTokenId, undefined, params.blockNumber !== undefined && params.blockHash ? { blockNumber: BigInt(params.blockNumber), blockHash: params.blockHash } : undefined);
  }

  if (mode === "synthetic_fixture") {
    const found = DEMO_FIXTURES.find((f) => f.tokenId === cleanTokenId);
    if (!found) {
      throw new RangeGuardError(
        "DATA_UNAVAILABLE",
        `Token ID #${cleanTokenId} is not in the offline fixture set. Available fixture tokenIds: ${DEMO_FIXTURES.map((f) => f.tokenId).join(", ")}.`,
        404,
        { tokenId: cleanTokenId, mode: "synthetic_fixture" }
      );
    }
    validateSnapshotConstraints(found);
    return found;
  }

  throw new RangeGuardError("DATA_UNAVAILABLE", "Live reads are unavailable.", 503);
}
