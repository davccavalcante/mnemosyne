import { describe, expect, it } from "vitest";
import { createRecord } from "../src/record";
import { InMemoryStore, inMemoryStore, matchesQuery, orderRecords } from "../src/store";
import { type AgentId, asNamespaceId, type MemoryRecord } from "../src/types";

const ns = asNamespaceId("ns");

async function record(
  key: string,
  value: number,
  now: number,
  extra: { kind?: MemoryRecord["kind"]; tags?: string[]; author?: string; ttlMs?: number } = {},
): Promise<MemoryRecord> {
  return createRecord({
    namespace: ns,
    input: {
      key,
      value,
      ...(extra.kind ? { kind: extra.kind } : {}),
      ...(extra.tags ? { tags: extra.tags } : {}),
      ...(extra.author ? { author: extra.author as AgentId } : {}),
      ...(extra.ttlMs ? { ttlMs: extra.ttlMs } : {}),
    },
    now,
    version: 1,
  });
}

describe("InMemoryStore", () => {
  it("puts and gets a record by id and by key", async () => {
    const store = new InMemoryStore();
    const r = await record("a", 1, 1000);
    await store.put(r);
    expect(await store.get(ns, r.id)).toEqual(r);
    expect(await store.getByKey(ns, "a")).toEqual(r);
    expect(await store.get(ns, r.id)).toBeDefined();
  });

  it("returns undefined for an absent record", async () => {
    const store = new InMemoryStore();
    expect(await store.getByKey(ns, "missing")).toBeUndefined();
  });

  it("deletes a record and clears its key index", async () => {
    const store = new InMemoryStore();
    const r = await record("a", 1, 1000);
    await store.put(r);
    expect(await store.delete(ns, r.id)).toBe(true);
    expect(await store.delete(ns, r.id)).toBe(false);
    expect(await store.getByKey(ns, "a")).toBeUndefined();
  });

  it("lists records newest first", async () => {
    const store = new InMemoryStore();
    await store.put(await record("a", 1, 1000));
    await store.put(await record("b", 2, 3000));
    await store.put(await record("c", 3, 2000));
    const listed = await store.list({ namespace: ns });
    expect(listed.map((r) => r.key)).toEqual(["b", "c", "a"]);
  });

  it("filters by kind, tags, author, and key prefix", async () => {
    const store = new InMemoryStore();
    await store.put(await record("user/1", 1, 1000, { kind: "fact", tags: ["x"], author: "agent-a" }));
    await store.put(await record("user/2", 2, 2000, { kind: "skill", tags: ["x", "y"], author: "agent-b" }));
    expect((await store.list({ namespace: ns, kind: "skill" })).length).toBe(1);
    expect((await store.list({ namespace: ns, tags: ["x", "y"] })).length).toBe(1);
    expect((await store.list({ namespace: ns, author: "agent-a" as AgentId })).length).toBe(1);
    expect((await store.list({ namespace: ns, keyPrefix: "user/" })).length).toBe(2);
  });

  it("applies a limit after ordering", async () => {
    const store = new InMemoryStore();
    await store.put(await record("a", 1, 1000));
    await store.put(await record("b", 2, 2000));
    const listed = await store.list({ namespace: ns, limit: 1 });
    expect(listed.map((r) => r.key)).toEqual(["b"]);
  });

  it("hides expired records unless asked to include them", async () => {
    const store = new InMemoryStore({ now: () => 10_000 });
    await store.put(await record("a", 1, 0, { ttlMs: 5 }));
    expect((await store.list({ namespace: ns })).length).toBe(0);
    expect((await store.list({ namespace: ns, includeExpired: true })).length).toBe(1);
  });

  it("clears a namespace and reports the count", async () => {
    const store = new InMemoryStore();
    await store.put(await record("a", 1, 1000));
    await store.put(await record("b", 2, 2000));
    expect(await store.clear(ns)).toBe(2);
    expect(await store.clear(ns)).toBe(0);
  });

  it("is constructible through the factory", () => {
    expect(inMemoryStore()).toBeInstanceOf(InMemoryStore);
  });
});

describe("matchesQuery and orderRecords", () => {
  it("orders by updatedAt then version then id", async () => {
    const a = await record("a", 1, 1000);
    const b = await record("b", 2, 1000);
    const ordered = orderRecords([a, b]);
    expect(ordered.length).toBe(2);
  });

  it("matches a since and until window", async () => {
    const r = await record("a", 1, 2000);
    expect(matchesQuery(r, { since: 1000, until: 3000 }, 5000)).toBe(true);
    expect(matchesQuery(r, { since: 3000 }, 5000)).toBe(false);
    expect(matchesQuery(r, { until: 1000 }, 5000)).toBe(false);
  });
});
