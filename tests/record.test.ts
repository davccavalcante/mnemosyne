import { describe, expect, it } from "vitest";
import { MnemosyneError } from "../src/errors";
import {
  contentHashOf,
  createRecord,
  deriveMemoryId,
  isExpired,
  isMemoryKind,
  normalizeKey,
  normalizeTags,
} from "../src/record";
import { asNamespaceId } from "../src/types";

const namespace = asNamespaceId("ns");

describe("normalizeKey", () => {
  it("trims a valid key", () => {
    expect(normalizeKey("  user/name  ")).toBe("user/name");
  });

  it("rejects an empty key", () => {
    expect(() => normalizeKey("   ")).toThrowError(MnemosyneError);
  });
});

describe("normalizeTags", () => {
  it("sorts and de-duplicates tags", () => {
    expect(normalizeTags(["b", "a", "b", " a "])).toEqual(["a", "b"]);
  });

  it("returns an empty array for undefined", () => {
    expect(normalizeTags(undefined)).toEqual([]);
  });
});

describe("isMemoryKind", () => {
  it("recognizes valid kinds", () => {
    expect(isMemoryKind("episodic")).toBe(true);
    expect(isMemoryKind("nope")).toBe(false);
  });
});

describe("contentHashOf", () => {
  it("is stable regardless of key order", async () => {
    const a = await contentHashOf({ x: 1, y: 2 });
    const b = await contentHashOf({ y: 2, x: 1 });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("deriveMemoryId", () => {
  it("is deterministic for the same namespace, key, and version", async () => {
    const a = await deriveMemoryId(namespace, "k", 1);
    const b = await deriveMemoryId(namespace, "k", 1);
    expect(a).toBe(b);
    expect(a.startsWith("mem_")).toBe(true);
  });

  it("differs across versions", async () => {
    const v1 = await deriveMemoryId(namespace, "k", 1);
    const v2 = await deriveMemoryId(namespace, "k", 2);
    expect(v1).not.toBe(v2);
  });
});

describe("createRecord", () => {
  it("builds a fully-formed record with derived fields", async () => {
    const record = await createRecord({
      namespace,
      input: { key: "greeting", value: "hello", tags: ["b", "a"] },
      now: 1000,
      version: 1,
    });
    expect(record.namespace).toBe(namespace);
    expect(record.key).toBe("greeting");
    expect(record.value).toBe("hello");
    expect(record.kind).toBe("fact");
    expect(record.author).toBe("anonymous");
    expect(record.tags).toEqual(["a", "b"]);
    expect(record.version).toBe(1);
    expect(record.createdAt).toBe(1000);
    expect(record.updatedAt).toBe(1000);
    expect(record.expiresAt).toBeUndefined();
    expect(record.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("resolves a ttl into an absolute expiry", async () => {
    const record = await createRecord({
      namespace,
      input: { key: "k", value: 1, ttlMs: 500 },
      now: 1000,
      version: 1,
    });
    expect(record.expiresAt).toBe(1500);
  });

  it("preserves createdAt on an update", async () => {
    const record = await createRecord({
      namespace,
      input: { key: "k", value: 2 },
      now: 2000,
      version: 2,
      createdAt: 1000,
    });
    expect(record.createdAt).toBe(1000);
    expect(record.updatedAt).toBe(2000);
    expect(record.version).toBe(2);
  });

  it("rejects an unrecognized kind", async () => {
    await expect(
      createRecord({
        namespace,
        // biome-ignore lint/suspicious/noExplicitAny: testing runtime validation of a bad kind
        input: { key: "k", value: 1, kind: "bogus" as any },
        now: 1,
        version: 1,
      }),
    ).rejects.toThrowError(MnemosyneError);
  });

  it("rejects a non-positive ttl", async () => {
    await expect(
      createRecord({ namespace, input: { key: "k", value: 1, ttlMs: 0 }, now: 1, version: 1 }),
    ).rejects.toThrowError(MnemosyneError);
  });
});

describe("isExpired", () => {
  it("is false without a ttl and true after expiry", async () => {
    const permanent = await createRecord({ namespace, input: { key: "k", value: 1 }, now: 0, version: 1 });
    expect(isExpired(permanent, 1_000_000)).toBe(false);
    const ttl = await createRecord({
      namespace,
      input: { key: "k", value: 1, ttlMs: 10 },
      now: 0,
      version: 1,
    });
    expect(isExpired(ttl, 5)).toBe(false);
    expect(isExpired(ttl, 10)).toBe(true);
  });
});
