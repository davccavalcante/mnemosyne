import { describe, expect, it } from "vitest";
import { verifyChain } from "../src/audit";
import { createMnemosyne, Mnemosyne } from "../src/mnemosyne";
import { generateSigningKeyPair, verifySnapshotSignature } from "../src/signing";
import { type AgentId, asNamespaceId } from "../src/types";

function clockFrom(start: number): () => number {
  let t = start;
  return () => {
    t += 1000;
    return t;
  };
}

describe("Mnemosyne facade", () => {
  it("remembers and recalls a value", async () => {
    const memory = new Mnemosyne({ now: clockFrom(0) });
    const record = await memory.remember({ key: "city", value: "Lisbon" });
    expect(record.version).toBe(1);
    expect(await memory.get("city")).toBe("Lisbon");
    expect(await memory.has("city")).toBe(true);
    expect(await memory.has("missing")).toBe(false);
  });

  it("increments the version while preserving createdAt", async () => {
    const memory = new Mnemosyne({ now: clockFrom(0) });
    const first = await memory.remember({ key: "k", value: 1 });
    const second = await memory.remember({ key: "k", value: 2 });
    expect(second.version).toBe(2);
    expect(second.createdAt).toBe(first.createdAt);
    expect(second.updatedAt).toBeGreaterThan(first.updatedAt);
    expect(await memory.get("k")).toBe(2);
  });

  it("forgets a key and reports absence", async () => {
    const memory = new Mnemosyne();
    await memory.set("k", "v");
    expect(await memory.forget("k")).toBe(true);
    expect(await memory.forget("k")).toBe(false);
    expect(await memory.get("k")).toBeUndefined();
  });

  it("queries within its namespace", async () => {
    const memory = new Mnemosyne({ now: clockFrom(0), agent: "agent-a" as AgentId });
    await memory.remember({ key: "a", value: 1, kind: "fact" });
    await memory.remember({ key: "b", value: 2, kind: "skill" });
    expect((await memory.query()).length).toBe(2);
    expect((await memory.query({ kind: "skill" })).length).toBe(1);
  });

  it("stamps the default author", async () => {
    const memory = new Mnemosyne({ agent: "agent-x" as AgentId });
    const record = await memory.remember({ key: "k", value: 1 });
    expect(record.author).toBe("agent-x");
  });

  it("exposes a shared context", async () => {
    const memory = new Mnemosyne({ now: clockFrom(0) });
    await memory.set("k", "v");
    expect(await memory.context().recent()).toHaveLength(1);
  });

  it("round trips a snapshot through restore", async () => {
    const source = new Mnemosyne({ now: clockFrom(0) });
    await source.set("a", 1);
    await source.set("b", 2);
    const snapshot = await source.snapshot();
    expect(snapshot.records.length).toBe(2);

    const target = new Mnemosyne({ now: clockFrom(100_000) });
    expect(await target.restore(snapshot)).toBe(2);
    expect(await target.get("a")).toBe(1);
    expect(await target.get("b")).toBe(2);
  });

  it("rejects an unsupported snapshot version", async () => {
    const memory = new Mnemosyne();
    await expect(
      memory.restore({ version: 99, namespace: undefined, exportedAt: 0, records: [] }),
    ).rejects.toThrowError();
  });

  it("seals a snapshot with a verifiable signature", async () => {
    const memory = new Mnemosyne({ now: clockFrom(0) });
    await memory.set("k", "v");
    const keyPair = await generateSigningKeyPair();
    const sealed = await memory.sealedSnapshot(keyPair);
    expect(await verifySnapshotSignature(sealed)).toBe(true);
  });

  it("records a tamper-evident audit chain when enabled", async () => {
    const memory = new Mnemosyne({ now: clockFrom(0), audit: true });
    expect(memory.auditing).toBe(true);
    await memory.remember({ key: "k", value: 1 });
    await memory.recall("k");
    await memory.forget("k");
    const trail = memory.auditTrail();
    expect(trail.map((e) => e.event.type)).toEqual(["remember", "recall", "forget"]);
    expect((await verifyChain(trail)).valid).toBe(true);
  });

  it("returns an empty trail when auditing is off", async () => {
    const memory = new Mnemosyne();
    expect(memory.auditing).toBe(false);
    expect(memory.auditTrail()).toEqual([]);
  });

  it("shares one audit chain across namespaces", async () => {
    const memory = new Mnemosyne({ now: clockFrom(0), audit: true });
    const other = memory.withNamespace(asNamespaceId("other"));
    await memory.set("a", 1);
    await other.set("b", 2);
    expect(memory.auditTrail().length).toBe(2);
  });

  it("does not lose a concurrent write to the same key", async () => {
    // Two agents write the same key at once. Without per-key serialization both read version 0, derive the same
    // record id, and one write is silently lost at version 1. Serialized, the writes order to versions 1 and 2.
    const memory = new Mnemosyne({ now: clockFrom(0) });
    await Promise.all([
      memory.remember({ key: "k", value: "from-a", author: "a" as AgentId }),
      memory.remember({ key: "k", value: "from-b", author: "b" as AgentId }),
    ]);
    const current = await memory.recall("k");
    expect(current?.version).toBe(2);
    const history = await memory.query({ includeExpired: true });
    expect(history.length).toBe(2);
  });

  it("keeps the audit chain valid under concurrent writes to different keys", async () => {
    const memory = new Mnemosyne({ now: clockFrom(0), audit: true });
    await Promise.all(
      Array.from({ length: 12 }, (_unused, i) => memory.remember({ key: `k/${i}`, value: i })),
    );
    const trail = memory.auditTrail();
    expect(trail.length).toBe(12);
    expect((await verifyChain(trail)).valid).toBe(true);
  });

  it("is constructible through the factory", () => {
    expect(createMnemosyne()).toBeInstanceOf(Mnemosyne);
  });
});
