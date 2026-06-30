import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXIT, parseArgs, run, VERSION } from "../src/cli/commands";

function capture(): {
  io: { out: (l: string) => void; err: (l: string) => void };
  out: string[];
  err: string[];
} {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l) => out.push(l), err: (l) => err.push(l) }, out, err };
}

describe("parseArgs", () => {
  it("splits a command, positionals, and flags", () => {
    const parsed = parseArgs(["remember", "k", "v", "--kind", "fact", "--audit"]);
    expect(parsed.command).toBe("remember");
    expect(parsed.positionals).toEqual(["k", "v"]);
    expect(parsed.flags["kind"]).toBe("fact");
    expect(parsed.flags["audit"]).toBe(true);
  });
});

describe("run", () => {
  let dir: string;
  let store: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "mnemosyne-cli-"));
    store = join(dir, "memory.json");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("prints the version", async () => {
    const { io, out } = capture();
    expect(await run(["--version"], io)).toBe(EXIT.OK);
    expect(out).toEqual([VERSION]);
  });

  it("prints help with a usage exit when no command is given", async () => {
    const { io, out } = capture();
    expect(await run([], io)).toBe(EXIT.USAGE);
    expect(out[0]).toContain("mnemosyne");
  });

  it("prints help on --help with a success exit", async () => {
    const { io } = capture();
    expect(await run(["--help"], io)).toBe(EXIT.OK);
  });

  it("remembers then recalls a value", async () => {
    const remembered = capture();
    expect(await run(["remember", "city", "Lisbon", "--store", store], remembered.io)).toBe(EXIT.OK);

    const recalled = capture();
    expect(await run(["recall", "city", "--store", store], recalled.io)).toBe(EXIT.OK);
    expect(recalled.out).toEqual(['"Lisbon"']);
  });

  it("parses a JSON value on remember", async () => {
    await run(["remember", "config", '{"on":true}', "--store", store], capture().io);
    const recalled = capture();
    await run(["recall", "config", "--store", store], recalled.io);
    expect(recalled.out[0]).toBe('{"on":true}');
  });

  it("returns not found for an absent recall", async () => {
    const { io } = capture();
    expect(await run(["recall", "ghost", "--store", store], io)).toBe(EXIT.NOT_FOUND);
  });

  it("forgets a key", async () => {
    await run(["remember", "k", "v", "--store", store], capture().io);
    expect(await run(["forget", "k", "--store", store], capture().io)).toBe(EXIT.OK);
    expect(await run(["forget", "k", "--store", store], capture().io)).toBe(EXIT.NOT_FOUND);
  });

  it("queries records", async () => {
    await run(["remember", "a", "1", "--store", store], capture().io);
    await run(["remember", "b", "2", "--store", store], capture().io);
    const { io, out } = capture();
    expect(await run(["query", "--store", store], io)).toBe(EXIT.OK);
    expect(out.at(-1)).toBe("2 record(s)");
  });

  it("derives a deterministic identity", async () => {
    const { io, out } = capture();
    expect(await run(["identity", "atlas", '{"tone":"precise"}'], io)).toBe(EXIT.OK);
    expect(out.some((l) => l.startsWith("fingerprint: "))).toBe(true);
    expect(out.some((l) => l === "dimensions: 256")).toBe(true);
  });

  it("snapshots and restores through files", async () => {
    await run(["remember", "k", "v", "--store", store], capture().io);
    const snapPath = join(dir, "snap.json");
    expect(await run(["snapshot", "--store", store, "--out", snapPath], capture().io)).toBe(EXIT.OK);

    const restored = capture();
    const store2 = join(dir, "memory2.json");
    expect(await run(["restore", snapPath, "--store", store2], restored.io)).toBe(EXIT.OK);
    expect(restored.out[0]).toContain("restored 1");
  });

  it("generates a key pair", async () => {
    const keyPath = join(dir, "key.json");
    expect(await run(["keygen", "--out", keyPath], capture().io)).toBe(EXIT.OK);
  });

  it("verifies an audit chain file and fails a tampered one", async () => {
    // Build an audited trail, write it, and verify it; then tamper and confirm the verify-failed exit code.
    const { AuditChain } = await import("../src/audit");
    const { asNamespaceId } = await import("../src/types");
    const { writeFile } = await import("node:fs/promises");
    const chain = new AuditChain();
    await chain.append({ type: "remember", namespace: asNamespaceId("ns"), at: 1000, key: "k" });
    const good = join(dir, "chain.json");
    await writeFile(good, JSON.stringify(chain.toArray()), "utf8");
    expect(await run(["audit-verify", good], capture().io)).toBe(EXIT.OK);

    const entries = chain.toArray().map((e) => ({ ...e, hash: "tampered" }));
    const bad = join(dir, "bad.json");
    await writeFile(bad, JSON.stringify(entries), "utf8");
    expect(await run(["audit-verify", bad], capture().io)).toBe(EXIT.VERIFY_FAILED);
  });

  it("returns a usage error for an unknown command", async () => {
    const { io } = capture();
    expect(await run(["frobnicate"], io)).toBe(EXIT.USAGE);
  });

  it("returns an invalid exit for a malformed identity", async () => {
    const { io } = capture();
    expect(await run(["identity", "atlas", "{not json}"], io)).toBe(EXIT.INVALID);
  });
});
