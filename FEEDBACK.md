# Uniswap v4 & Developer Platform Feedback (`FEEDBACK.md`)

**Project**: RangeGuard AI (v0.3.0 specification; work in progress)  
**Track**: Uniswap v4 / Agentic Markets  
**Date**: December 2026  

## 1. What Worked Well
- **Pinned `StateView` reads**: The Base reader calls `getSlot0` and `getPositionInfo` at the same block as PositionManager reads, then checks the block hash again. One historical position and block were compared across two RPC providers and a recorded SDK vector; this is not a guarantee of current balances or perfect RPC behavior.
- **Q96 fixed-point arithmetic**: BigInt calculations were checked against recorded SDK burn and mint vectors across multiple tick ranges, including one real historical position. These checks cover the tested vectors rather than proving universal parity.

## 2. Friction Points Observed During Build
- **PoolId-to-PoolKey Reverse Lookup**: Because `PoolId` is a one-way `keccak256(abi.encode(poolKey))` hash, validating `currency0`, `currency1`, `fee`, `tickSpacing`, and `hooks == address(0)` requires querying `PositionManager.getPoolAndPositionInfo(tokenId)` rather than trusting a raw `poolId` string. Emphasizing this in the v4 PositionManager quickstart docs would help analytics builders avoid trusting unverified pool IDs.
- **Accrued fee accounting**: Correct claimable fees require position-specific fee-growth accounting at the pinned block. The live reader now uses `getPositionInfo` and `getFeeGrowthInside` at that block and returns `null` if the fee read or calculation fails. Clearer end-to-end read-only examples, including wraparound and rounding, would help.

## 3. Suggestions for Agentic Tooling on Uniswap v4
- Provide an official JSON-Schema / Zod package for `PoolKey`, `PositionInfo`, and `ModifyLiquidities` actions so read-only decision-support agents can validate boundaries and decode human-reviewable unsigned calldata without custom ABI bit-unpacking.
