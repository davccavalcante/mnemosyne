import { describe, expect, it } from "vitest";
import { SharedContext, sharedContext } from "../src/context";
import { createRecord } from "../src/record";
import { InMemoryStore } from "../src/store";
import { type AgentId, asNamespaceId, type MemoryStore } from "../src/types";

const ns = asNamespaceId("team");

async function seed(): Promise<MemoryStore> {
  const store = new InMemoryStore();
  await store.put(
    await createRecord({
      namespace: ns,
      input: { key: "a", value: "first", author: "agent-a" as AgentId, kind: "fact" },
      now: 1000,
      version: 1,
    }),
  );
  await store.put(
    await createRecord({
      namespace: ns,
      input: { key: "b", value: "second", author: "agent-b" as AgentId, kind: "episodic" },
      now: 2000,
      version: 1,
    }),
  );
  await store.put(
    await createRecord({
      namespace: ns,
      input: { key: "c", value: "third", author: "agent-a" as AgentId, kind: "fact" },
      now: 3000,
      version: 1,
    }),
  );
  return store;
}

describe("SharedContext", () => {
  it("exposes its scope", async () => {
    const ctx = new SharedContext(await seed(), ns);
    expect(ctx.scope).toBe(ns);
  });

  it("returns recent records newest first", async () => {
    const ctx = sharedContext(await seed(), ns);
    const recent = await ctx.recent();
    expect(recent.map((r) => r.key)).toEqual(["c", "b", "a"]);
  });

  it("filters by kind", async () => {
    const ctx = new SharedContext(await seed(), ns);
    const facts = await ctx.ofKind("fact");
    expect(facts.map((r) => r.key)).toEqual(["c", "a"]);
  });

  it("lists distinct contributors sorted", async () => {
    const ctx = new SharedContext(await seed(), ns);
    expect(await ctx.contributors()).toEqual(["agent-a", "agent-b"]);
  });

  it("assembles a budgeted window that truncates by record count", async () => {
    const ctx = new SharedContext(await seed(), ns);
    const window = await ctx.window({ maxRecords: 2 });
    expect(window.records.length).toBe(2);
    expect(window.truncated).toBe(true);
  });

  it("assembles a window that fits everything when budget is ample", async () => {
    const ctx = new SharedContext(await seed(), ns);
    const window = await ctx.window({ maxChars: 10_000 });
    expect(window.records.length).toBe(3);
    expect(window.truncated).toBe(false);
    expect(window.chars).toBeGreaterThan(0);
  });

  it("builds a handoff bundle between two agents", async () => {
    const ctx = new SharedContext(await seed(), ns);
    const handoff = await ctx.handoff("agent-a" as AgentId, "agent-b" as AgentId, 4000);
    expect(handoff.from).toBe("agent-a");
    expect(handoff.to).toBe("agent-b");
    expect(handoff.at).toBe(4000);
    expect(handoff.records.length).toBe(3);
  });
});
