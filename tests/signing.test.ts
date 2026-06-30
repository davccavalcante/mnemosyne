import { describe, expect, it } from "vitest";
import { generateSigningKeyPair, signSnapshot, verifySnapshotSignature } from "../src/signing";
import { asNamespaceId, type MemorySnapshot } from "../src/types";

const snapshot: MemorySnapshot = {
  version: 1,
  namespace: asNamespaceId("ns"),
  exportedAt: 1000,
  records: [],
};

describe("Ed25519 snapshot signing", () => {
  it("generates an exportable key pair", async () => {
    const keyPair = await generateSigningKeyPair();
    expect(keyPair.publicKey.kty).toBe("OKP");
    expect(keyPair.privateKey.kty).toBe("OKP");
  });

  it("signs and verifies a snapshot", async () => {
    const keyPair = await generateSigningKeyPair();
    const signed = await signSnapshot(snapshot, keyPair, { signedAt: 1234 });
    expect(signed.algorithm).toBe("Ed25519");
    expect(signed.signedAt).toBe(1234);
    expect(await verifySnapshotSignature(signed)).toBe(true);
  });

  it("rejects a tampered snapshot", async () => {
    const keyPair = await generateSigningKeyPair();
    const signed = await signSnapshot(snapshot, keyPair);
    const tampered = {
      ...signed,
      snapshot: { ...signed.snapshot, exportedAt: 9999 },
    };
    expect(await verifySnapshotSignature(tampered)).toBe(false);
  });

  it("rejects a signature from a different key", async () => {
    const keyPair = await generateSigningKeyPair();
    const other = await generateSigningKeyPair();
    const signed = await signSnapshot(snapshot, keyPair);
    expect(await verifySnapshotSignature(signed, other.publicKey)).toBe(false);
  });

  it("is deterministic over the canonical snapshot", async () => {
    const keyPair = await generateSigningKeyPair();
    const a = await signSnapshot(snapshot, keyPair, { signedAt: 1 });
    const b = await signSnapshot(snapshot, keyPair, { signedAt: 1 });
    expect(a.signature).toBe(b.signature);
  });
});
