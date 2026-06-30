/**
 * Ed25519 signing of memory snapshots over Web Crypto. A signed snapshot carries a base64url Ed25519 signature
 * over the canonical JSON of the snapshot plus the public key needed to check it, so anyone can verify that an
 * exported memory came from the holder of the private key and has not been altered in transit between stores or
 * infrastructures. This is the cryptographic half of portable, auditable identity.
 */

import { canonicalize, utf8 } from "../canonical";
import { invariant } from "../errors";
import type { Jwk, MemorySnapshot, SignedSnapshot, SigningKeyPair } from "../types";
import { fromBase64Url, subtle, toBase64Url } from "../webcrypto";

const ALGORITHM = { name: "Ed25519" } as const;

/** Generate an exportable Ed25519 key pair as JSON Web Keys. */
export async function generateSigningKeyPair(): Promise<SigningKeyPair> {
  const generated = await subtle().generateKey(ALGORITHM, true, ["sign", "verify"]);
  invariant(
    "privateKey" in generated && "publicKey" in generated,
    "INVALID_STATE",
    "Ed25519 generateKey did not return a key pair",
  );
  const publicKey = await subtle().exportKey("jwk", generated.publicKey);
  const privateKey = await subtle().exportKey("jwk", generated.privateKey);
  return { publicKey, privateKey };
}

/** Options governing how a snapshot signature is stamped. */
export interface SignOptions {
  /** Milliseconds since the Unix epoch recorded in the envelope; injectable for deterministic tests. */
  readonly signedAt?: number;
}

/** Sign a memory snapshot with an Ed25519 key pair, embedding the public key for later verification. */
export async function signSnapshot(
  snapshot: MemorySnapshot,
  keyPair: SigningKeyPair,
  options: SignOptions = {},
): Promise<SignedSnapshot> {
  const privateKey = await subtle().importKey("jwk", keyPair.privateKey, ALGORITHM, false, ["sign"]);
  const signature = await subtle().sign(ALGORITHM, privateKey, utf8(canonicalize(snapshot)));
  return {
    snapshot,
    algorithm: "Ed25519",
    signature: toBase64Url(new Uint8Array(signature)),
    publicKey: keyPair.publicKey,
    signedAt: options.signedAt ?? Date.now(),
  };
}

/**
 * Verify a signed snapshot. Uses the supplied public key, or the one embedded in the envelope. Returns `false`
 * (never throws) when the signature does not match, so callers can branch on the result.
 */
export async function verifySnapshotSignature(signed: SignedSnapshot, publicKeyJwk?: Jwk): Promise<boolean> {
  invariant(
    signed.algorithm === "Ed25519",
    "INVALID_SIGNATURE",
    `unsupported algorithm: ${signed.algorithm}`,
  );
  const jwk = publicKeyJwk ?? signed.publicKey;
  try {
    const publicKey = await subtle().importKey("jwk", jwk, ALGORITHM, false, ["verify"]);
    return await subtle().verify(
      ALGORITHM,
      publicKey,
      fromBase64Url(signed.signature),
      utf8(canonicalize(signed.snapshot)),
    );
  } catch {
    return false;
  }
}
