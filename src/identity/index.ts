/**
 * Deterministic identity projection, the HIM core of Mnemosyne. A persona definition is projected to a fixed
 * 256-dimensional vector with no model, no randomness, and no platform-specific behavior, so the same persona
 * yields the same vector byte for byte on Node, the browser, and the edge, and crucially across model swaps. The
 * projection seeds an SHA-256 counter-mode expansion with the canonical persona, producing 256 bytes that map to
 * 256 components in `[-1, 1]`. The fingerprint is the SHA-256 of the canonical vector, a compact stable identity.
 *
 * Because the vector never depends on which model is answering, an agent that swaps GPT for Claude keeps the same
 * identity fingerprint, and {@link identityDistance} stays at zero. This is a deterministic fingerprint of the
 * persona definition, not a measurement of model behavior: the distance detects edits to the persona, it does not
 * assert that a different model responds the same way under the same persona.
 */

import { canonicalize } from "../canonical";
import { invariant } from "../errors";
import { byteToUnitSigned, cosineDistance, cosineSimilarity, roundTo } from "../numeric";
import { type EntityId, IDENTITY_DIMENSIONS, type Identity, type PersonaDefinition } from "../types";
import { sha256Bytes, sha256Hex } from "../webcrypto";

const BYTES_PER_BLOCK = 32;
const BLOCKS = IDENTITY_DIMENSIONS / BYTES_PER_BLOCK;

/** Validate a persona definition before projecting it. */
function assertPersona(persona: PersonaDefinition): void {
  invariant(
    typeof persona.entity === "string" && persona.entity.length > 0,
    "INVALID_PERSONA",
    "persona.entity must be a non-empty entity id",
    { entity: persona.entity },
  );
  invariant(
    persona.traits !== null && typeof persona.traits === "object",
    "INVALID_PERSONA",
    "persona.traits must be an object",
  );
  if (persona.version !== undefined) {
    invariant(
      Number.isInteger(persona.version) && persona.version >= 1,
      "INVALID_PERSONA",
      "persona.version must be a positive integer",
      { version: persona.version },
    );
  }
}

/**
 * Project a persona definition to a deterministic vector of length {@link IDENTITY_DIMENSIONS}. The seed is the
 * canonical persona, so trait order never matters, and each component lies in `[-1, 1]`, rounded to a fixed
 * precision so floating-point representation never diverges across engines.
 */
export async function projectPersona(persona: PersonaDefinition): Promise<readonly number[]> {
  assertPersona(persona);
  const seed = canonicalize({
    entity: persona.entity,
    traits: persona.traits,
    version: persona.version ?? 1,
  });
  const bytes = new Uint8Array(IDENTITY_DIMENSIONS);
  for (let block = 0; block < BLOCKS; block += 1) {
    const digest = await sha256Bytes(`${seed}#${block}`);
    bytes.set(digest, block * BYTES_PER_BLOCK);
  }
  const vector: number[] = [];
  for (let index = 0; index < IDENTITY_DIMENSIONS; index += 1) {
    vector.push(roundTo(byteToUnitSigned(bytes[index] as number), 6));
  }
  return vector;
}

/** Lowercase hex SHA-256 of a canonical vector, the compact identity fingerprint. */
export function fingerprintOf(vector: readonly number[]): Promise<string> {
  return sha256Hex(canonicalize(vector));
}

/**
 * Derive a full {@link Identity} from a persona definition: the 256-dimensional vector plus its fingerprint. The
 * result is reproducible, so persisting and re-deriving an identity always agrees.
 */
export async function deriveIdentity(persona: PersonaDefinition): Promise<Identity> {
  const vector = await projectPersona(persona);
  const fingerprint = await fingerprintOf(vector);
  return {
    entity: persona.entity,
    vector,
    fingerprint,
    dimensions: IDENTITY_DIMENSIONS,
  };
}

/**
 * The directional distance between two identities, in `[0, 2]`. Zero means the persona is unchanged, which is the
 * expected result across a model swap; a positive value quantifies drift. Throws when the dimensions differ.
 */
export function identityDistance(a: Identity, b: Identity): number {
  invariant(
    a.vector.length === b.vector.length,
    "INVALID_IDENTITY",
    "identities must share dimensionality to compare",
    { a: a.vector.length, b: b.vector.length },
  );
  return roundTo(cosineDistance(a.vector, b.vector), 6);
}

/** The directional similarity between two identities, in `[-1, 1]`. One means an unchanged persona. */
export function identitySimilarity(a: Identity, b: Identity): number {
  invariant(
    a.vector.length === b.vector.length,
    "INVALID_IDENTITY",
    "identities must share dimensionality to compare",
    { a: a.vector.length, b: b.vector.length },
  );
  return roundTo(cosineSimilarity(a.vector, b.vector), 6);
}

/**
 * Whether two identities match within a tolerance. Two identities derived from the same persona always match
 * exactly, because the fingerprints are equal; the tolerance governs near matches when traits drift slightly.
 */
export function identityMatches(a: Identity, b: Identity, tolerance = 0): boolean {
  if (a.fingerprint === b.fingerprint) {
    return true;
  }
  invariant(tolerance >= 0 && tolerance <= 2, "INVALID_IDENTITY", "tolerance must lie in [0, 2]", {
    tolerance,
  });
  return identityDistance(a, b) <= tolerance;
}

/** A convenience constructor for a persona definition, branding the entity id. */
export function definePersona(
  entity: string,
  traits: PersonaDefinition["traits"],
  version?: number,
): PersonaDefinition {
  return version === undefined
    ? { entity: entity as EntityId, traits }
    : { entity: entity as EntityId, traits, version };
}
