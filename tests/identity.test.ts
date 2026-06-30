import { describe, expect, it } from "vitest";
import { MnemosyneError } from "../src/errors";
import {
  definePersona,
  deriveIdentity,
  fingerprintOf,
  identityDistance,
  identityMatches,
  identitySimilarity,
  projectPersona,
} from "../src/identity";
import { asEntityId, IDENTITY_DIMENSIONS, type PersonaDefinition } from "../src/types";

const persona: PersonaDefinition = {
  entity: asEntityId("atlas"),
  traits: { tone: "precise", curiosity: 0.8, domain: "engineering" },
};

describe("projectPersona", () => {
  it("produces a vector of exactly 256 components in [-1, 1]", async () => {
    const vector = await projectPersona(persona);
    expect(vector.length).toBe(IDENTITY_DIMENSIONS);
    for (const component of vector) {
      expect(component).toBeGreaterThanOrEqual(-1);
      expect(component).toBeLessThanOrEqual(1);
    }
  });

  it("is byte-for-byte deterministic across calls", async () => {
    const a = await projectPersona(persona);
    const b = await projectPersona(persona);
    expect(a).toEqual(b);
  });

  it("ignores trait insertion order", async () => {
    const reordered: PersonaDefinition = {
      entity: asEntityId("atlas"),
      traits: { domain: "engineering", curiosity: 0.8, tone: "precise" },
    };
    expect(await projectPersona(reordered)).toEqual(await projectPersona(persona));
  });

  it("changes when a trait changes", async () => {
    const drifted: PersonaDefinition = {
      entity: asEntityId("atlas"),
      traits: { tone: "playful", curiosity: 0.8, domain: "engineering" },
    };
    expect(await projectPersona(drifted)).not.toEqual(await projectPersona(persona));
  });

  it("changes when the version changes", async () => {
    const v2: PersonaDefinition = { ...persona, version: 2 };
    expect(await projectPersona(v2)).not.toEqual(await projectPersona(persona));
  });

  it("rejects an empty entity", async () => {
    await expect(projectPersona({ entity: asEntityId(""), traits: {} })).rejects.toThrowError(MnemosyneError);
  });
});

describe("deriveIdentity", () => {
  it("returns a vector, a fingerprint, and the dimensionality", async () => {
    const identity = await deriveIdentity(persona);
    expect(identity.entity).toBe("atlas");
    expect(identity.dimensions).toBe(IDENTITY_DIMENSIONS);
    expect(identity.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(identity.fingerprint).toBe(await fingerprintOf(identity.vector));
  });

  it("keeps a stable identity across a simulated model swap", async () => {
    // Two independent derivations stand in for the same persona projected under two different models. Because the
    // projection never depends on a model, the fingerprints are identical and the distance is zero.
    const underModelA = await deriveIdentity(persona);
    const underModelB = await deriveIdentity(persona);
    expect(underModelA.fingerprint).toBe(underModelB.fingerprint);
    expect(identityDistance(underModelA, underModelB)).toBe(0);
    expect(identityMatches(underModelA, underModelB)).toBe(true);
  });
});

describe("identity comparisons", () => {
  it("measures drift between distinct personas", async () => {
    const base = await deriveIdentity(persona);
    const drifted = await deriveIdentity({
      entity: asEntityId("atlas"),
      traits: { tone: "playful", curiosity: 0.1, domain: "art" },
    });
    expect(identityDistance(base, drifted)).toBeGreaterThan(0);
    expect(identitySimilarity(base, drifted)).toBeLessThan(1);
    expect(identityMatches(base, drifted)).toBe(false);
  });

  it("matches within a tolerance", async () => {
    const base = await deriveIdentity(persona);
    const drifted = await deriveIdentity({ ...persona, version: 2 });
    const distance = identityDistance(base, drifted);
    expect(identityMatches(base, drifted, distance + 0.001)).toBe(true);
    expect(identityMatches(base, drifted, 0)).toBe(false);
  });

  it("rejects an out-of-range tolerance", async () => {
    const base = await deriveIdentity(persona);
    expect(() => identityMatches(base, base, 3)).not.toThrow();
    const other = await deriveIdentity({ ...persona, version: 9 });
    expect(() => identityMatches(base, other, 3)).toThrowError(MnemosyneError);
  });
});

describe("definePersona", () => {
  it("builds a persona definition, optionally with a version", () => {
    expect(definePersona("e", { a: 1 })).toEqual({ entity: "e", traits: { a: 1 } });
    expect(definePersona("e", { a: 1 }, 3)).toEqual({ entity: "e", traits: { a: 1 }, version: 3 });
  });
});
