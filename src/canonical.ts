/**
 * Deterministic, sorted-key JSON serialization used for hashing, signing, and identity projection. Object keys
 * are emitted in sorted order at every depth and `undefined` values are dropped, so two structurally equal values
 * always produce the same bytes regardless of insertion order. This is the foundation of the tamper-evident audit
 * chain, the Ed25519 snapshot signatures, and the byte-for-byte deterministic identity: the same persona always
 * projects to the same vector, and the same memory always hashes identically.
 */

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const child = source[key];
      if (child !== undefined) {
        sorted[key] = sortValue(child);
      }
    }
    return sorted;
  }
  return value;
}

/** Serialize a value to canonical JSON with deterministically ordered keys. */
export function canonicalize(value: unknown): string {
  return JSON.stringify(sortValue(value)) ?? "null";
}

/**
 * Encode a string to UTF-8 bytes via the global {@link TextEncoder} (node-free), backed by a plain `ArrayBuffer`
 * so the result is directly accepted by Web Crypto's `digest`, `sign`, and `verify`.
 */
export function utf8(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text);
  const view = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  view.set(encoded);
  return view;
}
