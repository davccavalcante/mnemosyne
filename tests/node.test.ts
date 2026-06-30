import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fileMemoryStore, Mnemosyne } from "../src/node";
import { type AgentId, asNamespaceId } from "../src/types";

const ns = asNamespaceId("disk");

describe("fileMemoryStore", () => {
  let dir: string;
  let path: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "mnemosyne-test-"));
    path = join(dir, "memory.json");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("persists memory across store instances backed by the same file", async () => {
    const first = new Mnemosyne({ store: fileMemoryStore(path), namespace: ns });
    await first.set("city", "Porto");
    await first.set("count", 3);

    const second = new Mnemosyne({ store: fileMemoryStore(path), namespace: ns });
    expect(await second.get("city")).toBe("Porto");
    expect(await second.get("count")).toBe(3);
    expect((await second.query()).length).toBe(2);
  });

  it("survives a delete and reflects it in a fresh instance", async () => {
    const writer = new Mnemosyne({ store: fileMemoryStore(path), namespace: ns });
    await writer.set("k", "v");
    expect(await writer.forget("k")).toBe(true);

    const reader = new Mnemosyne({ store: fileMemoryStore(path), namespace: ns });
    expect(await reader.get("k")).toBeUndefined();
  });

  it("starts empty when the file does not yet exist", async () => {
    const memory = new Mnemosyne({ store: fileMemoryStore(join(dir, "absent.json")), namespace: ns });
    expect((await memory.query()).length).toBe(0);
  });

  it("does not lose writes when two agents share one file in the same process", async () => {
    // Two facades over the same file stand in for two agents in a pool. Interleaved writes must all survive: a
    // stale-cache backend would clobber the other agent's keys and lose half the records.
    const path = join(dir, "shared.json");
    const agentA = new Mnemosyne({ store: fileMemoryStore(path), namespace: ns });
    const agentB = new Mnemosyne({ store: fileMemoryStore(path), namespace: ns });
    for (let i = 0; i < 10; i += 1) {
      await agentA.remember({ key: `a/${i}`, value: i, author: "agent-a" as AgentId });
      await agentB.remember({ key: `b/${i}`, value: i, author: "agent-b" as AgentId });
    }
    const reader = new Mnemosyne({ store: fileMemoryStore(path), namespace: ns });
    expect((await reader.query()).length).toBe(20);
    expect(await reader.get("a/7")).toBe(7);
    expect(await reader.get("b/3")).toBe(3);
  });

  it("serializes concurrent writes to one file without loss", async () => {
    // Fire writes without awaiting each one; the per-path write chain must serialize them so none is lost.
    const path = join(dir, "concurrent.json");
    const memory = new Mnemosyne({ store: fileMemoryStore(path), namespace: ns });
    await Promise.all(
      Array.from({ length: 15 }, (_unused, i) => memory.remember({ key: `k/${i}`, value: i })),
    );
    const reader = new Mnemosyne({ store: fileMemoryStore(path), namespace: ns });
    expect((await reader.query()).length).toBe(15);
  });
});
