import { describe, expect, it } from "vitest";
import { type EdgeKvNamespace, edgeKvStore, Mnemosyne } from "../src/edge";
import { asNamespaceId } from "../src/types";

/** A minimal in-memory stand-in for a Cloudflare Workers KV namespace. */
function fakeKvNamespace(): EdgeKvNamespace {
  const map = new Map<string, string>();
  return {
    get: (key) => Promise.resolve(map.get(key) ?? null),
    put: (key, value) => {
      map.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      map.delete(key);
      return Promise.resolve();
    },
    list: ({ prefix }) =>
      Promise.resolve({
        keys: [...map.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      }),
  };
}

describe("edge barrel", () => {
  it("re-exports the core facade", () => {
    expect(typeof Mnemosyne).toBe("function");
  });

  it("adapts an edge key-value namespace into a working store", async () => {
    const store = edgeKvStore(fakeKvNamespace(), { now: () => 1000 });
    const memory = new Mnemosyne({ store, namespace: asNamespaceId("edge"), now: () => 1000 });
    await memory.set("a", { greeting: "hi" });
    await memory.set("b", 2);
    expect(await memory.get("a")).toEqual({ greeting: "hi" });
    expect((await memory.query()).length).toBe(2);
    expect(await memory.forget("a")).toBe(true);
    expect(await memory.get("a")).toBeUndefined();
    expect((await memory.query()).length).toBe(1);
  });

  it("persists across two facades sharing one namespace binding", async () => {
    const kv = fakeKvNamespace();
    const first = new Mnemosyne({ store: edgeKvStore(kv), namespace: asNamespaceId("shared") });
    await first.set("k", "v");
    const second = new Mnemosyne({ store: edgeKvStore(kv), namespace: asNamespaceId("shared") });
    expect(await second.get("k")).toBe("v");
  });
});
