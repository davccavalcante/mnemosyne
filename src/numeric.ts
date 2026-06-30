/**
 * Pure, deterministic numeric helpers for the 256-dimensional identity projection. No randomness, no global
 * state: every function maps the same input to the same output, which is what lets a persona project to the same
 * vector byte for byte across runtimes and across model swaps. All vector math is plain IEEE-754 double
 * arithmetic, finite-checked, with no platform-specific behavior.
 */

import { invariant } from "./errors";

/** Clamp a finite number into the inclusive range `[min, max]`. */
export function clamp(value: number, min: number, max: number): number {
  invariant(Number.isFinite(value), "NUMERIC", "value must be finite", { value });
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

/**
 * Map a byte (0 to 255) to a deterministic float in the inclusive range `[-1, 1]`. The mapping is uniform and
 * exact at the endpoints: byte 0 maps to -1 and byte 255 maps to 1, so the projection has no directional bias.
 */
export function byteToUnitSigned(byte: number): number {
  invariant(Number.isInteger(byte) && byte >= 0 && byte <= 255, "NUMERIC", "byte must be 0 to 255", { byte });
  return (byte / 255) * 2 - 1;
}

/** Euclidean (L2) norm of a vector. Returns 0 for the zero vector. */
export function magnitude(vector: readonly number[]): number {
  let sum = 0;
  for (const component of vector) {
    invariant(Number.isFinite(component), "NUMERIC", "vector component must be finite", { component });
    sum += component * component;
  }
  return Math.sqrt(sum);
}

/**
 * Cosine similarity of two equal-length vectors, in the range `[-1, 1]`. Two identical unit vectors return 1,
 * orthogonal vectors return 0, and opposite vectors return -1. Throws when the lengths differ. When either vector
 * has zero magnitude the similarity is defined as 0, since direction is undefined.
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  invariant(a.length === b.length, "NUMERIC", "vectors must have equal length", {
    a: a.length,
    b: b.length,
  });
  let dot = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += (a[index] as number) * (b[index] as number);
  }
  const denominator = magnitude(a) * magnitude(b);
  if (denominator === 0) {
    return 0;
  }
  // Round to twelve decimals before clamping so floating-point noise never leaves an exact alignment just shy of
  // 1 or -1, which keeps identical and opposite vectors at exactly 1 and -1.
  return clamp(roundTo(dot / denominator, 12), -1, 1);
}

/**
 * Cosine distance of two equal-length vectors, in the range `[0, 2]`, defined as `1 - cosineSimilarity`. Zero
 * means identical direction (stable identity), values near 1 mean unrelated, and values near 2 mean opposed.
 */
export function cosineDistance(a: readonly number[], b: readonly number[]): number {
  return 1 - cosineSimilarity(a, b);
}

/** Round a number to a fixed number of decimal places, deterministically, for stable display and comparison. */
export function roundTo(value: number, decimals: number): number {
  invariant(Number.isFinite(value), "NUMERIC", "value must be finite", { value });
  invariant(
    Number.isInteger(decimals) && decimals >= 0,
    "NUMERIC",
    "decimals must be a non-negative integer",
    {
      decimals,
    },
  );
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
