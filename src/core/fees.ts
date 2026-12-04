/** Uniswap v4 Position.update: fee growth subtraction wraps modulo 2^256. */
export function calculateUncollectedFeeRaw(currentGrowthX128: bigint, lastGrowthX128: bigint, liquidity: bigint): bigint {
  const max256 = 1n << 256n;
  if (currentGrowthX128 < 0n || currentGrowthX128 >= max256 || lastGrowthX128 < 0n || lastGrowthX128 >= max256 || liquidity < 0n || liquidity >= (1n << 128n)) {
    throw new RangeError("Invalid fee growth or liquidity");
  }
  const growthDelta = BigInt.asUintN(256, currentGrowthX128 - lastGrowthX128);
  const fees = (growthDelta * liquidity) >> 128n;
  if (fees >= (1n << 128n)) throw new RangeError("Uncollected fees exceed uint128");
  return fees;
}
