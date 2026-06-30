import { describe, expect, it } from "vitest";
import { AuditChain, GENESIS_HASH, hashEntry, verifyChain } from "../src/audit";
import { type AuditEntry, asAgentId, asNamespaceId } from "../src/types";

const ns = asNamespaceId("ns");
const agent = asAgentId("agent-a");

async function buildChain(): Promise<AuditChain> {
  const chain = new AuditChain();
  await chain.append({ type: "remember", namespace: ns, at: 1000, agent, key: "a" });
  await chain.append({ type: "recall", namespace: ns, at: 2000, agent, key: "a" });
  await chain.append({ type: "forget", namespace: ns, at: 3000, agent, key: "a" });
  return chain;
}

describe("AuditChain", () => {
  it("starts empty with the genesis head", () => {
    const chain = new AuditChain();
    expect(chain.length).toBe(0);
    expect(chain.head).toBe(GENESIS_HASH);
  });

  it("links each entry to the previous head", async () => {
    const chain = await buildChain();
    expect(chain.length).toBe(3);
    const entries = chain.toArray();
    expect(entries[0]?.previousHash).toBe(GENESIS_HASH);
    expect(entries[1]?.previousHash).toBe(entries[0]?.hash);
    expect(entries[2]?.previousHash).toBe(entries[1]?.hash);
    expect(chain.head).toBe(entries[2]?.hash);
  });

  it("assigns monotonic sequence numbers", async () => {
    const chain = await buildChain();
    expect(chain.toArray().map((e) => e.event.sequence)).toEqual([0, 1, 2]);
  });
});

describe("verifyChain", () => {
  it("accepts an intact chain", async () => {
    const chain = await buildChain();
    const result = await verifyChain(chain.toArray());
    expect(result.valid).toBe(true);
    expect(result.length).toBe(3);
    expect(result.brokenAt).toBeUndefined();
  });

  it("accepts an empty chain", async () => {
    expect((await verifyChain([])).valid).toBe(true);
  });

  it("detects a tampered payload", async () => {
    const entries = (await buildChain()).toArray().map((e) => ({ ...e }));
    const tampered: AuditEntry[] = [...entries];
    tampered[1] = {
      ...(tampered[1] as AuditEntry),
      event: { ...(tampered[1] as AuditEntry).event, key: "hacked" },
    };
    const result = await verifyChain(tampered);
    expect(result.valid).toBe(false);
    expect(result.brokenAt).toBe(1);
  });

  it("detects a reordered chain", async () => {
    const entries = (await buildChain()).toArray();
    const reordered = [entries[1], entries[0], entries[2]] as AuditEntry[];
    expect((await verifyChain(reordered)).valid).toBe(false);
  });

  it("detects a deleted entry", async () => {
    const entries = (await buildChain()).toArray();
    const missing = [entries[0], entries[2]] as AuditEntry[];
    expect((await verifyChain(missing)).valid).toBe(false);
  });

  it("can rebuild a chain from exported entries", async () => {
    const entries = (await buildChain()).toArray();
    const rebuilt = AuditChain.from(entries);
    expect(rebuilt.length).toBe(3);
    expect(rebuilt.head).toBe(entries[2]?.hash);
  });
});

describe("hashEntry", () => {
  it("is deterministic", async () => {
    const chain = await buildChain();
    const entry = chain.toArray()[0] as AuditEntry;
    expect(await hashEntry(entry.event, entry.previousHash)).toBe(entry.hash);
  });
});

describe("AuditChain under concurrency", () => {
  it("links a valid chain even when appends are fired concurrently", async () => {
    // Concurrent appends must serialize: without it, two appends read the same head, hash off it in parallel, and
    // push two entries with the same previousHash, breaking the chain.
    const chain = new AuditChain();
    await Promise.all(
      Array.from({ length: 16 }, (_unused, i) =>
        chain.append({ type: "remember", namespace: ns, at: 1000 + i, key: `k/${i}` }),
      ),
    );
    const entries = chain.toArray();
    expect(entries.length).toBe(16);
    expect(entries.map((e) => e.event.sequence)).toEqual([...Array(16).keys()]);
    expect((await verifyChain(entries)).valid).toBe(true);
  });
});
