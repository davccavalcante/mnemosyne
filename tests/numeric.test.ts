import { describe, expect, it } from "vitest";
import { MnemosyneError } from "../src/errors";
import {
  byteToUnitSigned,
  clamp,
  cosineDistance,
  cosineSimilarity,
  magnitude,
  roundTo,
} from "../src/numeric";

describe("clamp", () => {
  it("clamps below, within, and above the range", () => {
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(50, 0, 10)).toBe(10);
  });

  it("rejects a non-finite value", () => {
    expect(() => clamp(Number.NaN, 0, 1)).toThrowError(MnemosyneError);
  });
});

describe("byteToUnitSigned", () => {
  it("maps the endpoints exactly to -1 and 1", () => {
    expect(byteToUnitSigned(0)).toBe(-1);
    expect(byteToUnitSigned(255)).toBe(1);
  });

  it("rejects out-of-range bytes", () => {
    expect(() => byteToUnitSigned(256)).toThrowError(MnemosyneError);
    expect(() => byteToUnitSigned(-1)).toThrowError(MnemosyneError);
  });
});

describe("magnitude", () => {
  it("computes the L2 norm", () => {
    expect(magnitude([3, 4])).toBe(5);
  });

  it("is zero for the zero vector", () => {
    expect(magnitude([0, 0, 0])).toBe(0);
  });
});

describe("cosineSimilarity and cosineDistance", () => {
  it("returns 1 for identical direction", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBe(1);
    expect(cosineDistance([1, 2, 3], [1, 2, 3])).toBe(0);
  });

  it("returns 0 for orthogonal vectors", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it("returns -1 for opposite vectors", () => {
    expect(cosineSimilarity([1, 1], [-1, -1])).toBe(-1);
  });

  it("treats a zero vector as similarity zero", () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });

  it("rejects mismatched lengths", () => {
    expect(() => cosineSimilarity([1], [1, 2])).toThrowError(MnemosyneError);
  });
});

describe("roundTo", () => {
  it("rounds to a fixed precision", () => {
    expect(roundTo(1.23456789, 4)).toBe(1.2346);
  });

  it("rejects negative decimals", () => {
    expect(() => roundTo(1, -1)).toThrowError(MnemosyneError);
  });
});
