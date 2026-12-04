import { describe, expect, it } from "vitest";
import { calculateUncollectedFeeRaw } from "./fees";

describe("v4 uncollected fees", () => {
  const q = 1n << 128n;
  it("rounds down and preserves genuine zero", () => {
    expect(calculateUncollectedFeeRaw(q / 2n, 0n, 3n)).toBe(1n);
    expect(calculateUncollectedFeeRaw(q, q, 3n)).toBe(0n);
  });
  it("uses uint256 wraparound for growth", () => {
    expect(calculateUncollectedFeeRaw(1n, (1n << 256n) - 1n, q / 2n)).toBe(1n);
  });
  it("rejects out-of-range values and uint128 fee overflow", () => {
    expect(() => calculateUncollectedFeeRaw(-1n, 0n, 1n)).toThrow();
    expect(() => calculateUncollectedFeeRaw(1n << 256n, 0n, 1n)).toThrow();
    expect(() => calculateUncollectedFeeRaw(q, 0n, q)).toThrow();
    expect(() => calculateUncollectedFeeRaw((1n << 256n) - 1n, 0n, q - 1n)).toThrow();
  });
});
