import { describe, expect, it } from "vitest";
import { type KvBackend, kvMemoryStore, personaGuard, rememberConversation } from "../src/adapter";
import { deriveIdentity } from "../src/identity";
import { Mnemosyne } from "../src/mnemosyne";
import { asEntityId, asNamespaceId, type PersonaDefinition } from "../src/types";

/** A minimal in-memory KvBackend for exercising the adapter. */
function memoryKv(): KvBackend {
  const map = new Map<string, string>();
  return {
    get: (key) => Promise.resolve(map.get(key)),
    put: (key, value) => {
      map.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      map.delete(key);
      return Promise.resolve();
    },
    list: (prefix) => Promise.resolve([...map.keys()].filter((k) => k.startsWith(prefix))),
  };
}

const ns = asNamespaceId("ns");

describe("kvMemoryStore", () => {
  it("behaves like the in-memory store over a key-value backend", async () => {
    const store = kvMemoryStore(memoryKv(), { now: () => 5000 });
    const memory = new Mnemosyne({ store, namespace: ns, now: () => 1000 });
    await memory.set("a", 1);
    await memory.set("b", 2);
    expect(await memory.get("a")).toBe(1);
    expect((await memory.query()).length).toBe(2);
    expect(await memory.forget("a")).toBe(true);
    expect(await memory.get("a")).toBeUndefined();
  });

  it("clears a namespace", async () => {
    const store = kvMemoryStore(memoryKv());
    const memory = new Mnemosyne({ store, namespace: ns });
    await memory.remember({ key: "k", value: 1 });
    await memory.remember({ key: "j", value: 2 });
    expect(await store.clear(ns)).toBe(2);
    expect(await memory.get("k")).toBeUndefined();
  });
});

describe("personaGuard", () => {
  const persona: PersonaDefinition = {
    entity: asEntityId("atlas"),
    traits: { tone: "precise" },
  };

  it("reports stability when the persona is unchanged across a model swap", async () => {
    const baseline = await deriveIdentity(persona);
    const result = await personaGuard(baseline, persona);
    expect(result.stable).toBe(true);
    expect(result.distance).toBe(0);
    expect(result.fingerprint).toBe(baseline.fingerprint);
  });

  it("reports drift when the persona changed", async () => {
    const baseline = await deriveIdentity(persona);
    const result = await personaGuard(baseline, {
      entity: asEntityId("atlas"),
      traits: { tone: "playful" },
    });
    expect(result.stable).toBe(false);
    expect(result.distance).toBeGreaterThan(0);
  });
});

describe("rememberConversation", () => {
  it("records each message as ordered episodic memory", async () => {
    const memory = new Mnemosyne({ namespace: ns, now: () => 1000 });
    const stored = await rememberConversation(memory, "session-1", [
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
    ]);
    expect(stored.length).toBe(2);
    expect(stored.every((r) => r.kind === "episodic")).toBe(true);
    const recalled = await memory.recall("session-1/000000");
    expect((recalled?.value as { content: string }).content).toBe("hi");
  });

  it("rejects an empty session key", async () => {
    const memory = new Mnemosyne();
    await expect(rememberConversation(memory, "", [])).rejects.toThrowError();
  });
});
