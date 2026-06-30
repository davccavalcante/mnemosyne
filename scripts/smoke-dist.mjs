// Distribution smoke test. Exercises the compiled ESM and CJS artifacts, several subpath exports, a real
// remember and recall round trip, the deterministic identity projection, the tamper-evident audit chain, Ed25519
// snapshot signing, the MCP tool surface, the edge key-value adapter, and the compiled CLI spawned as a single
// Node process (never a wrapper, whose signal forwarding would mask exit codes). Run after `pnpm run build`.
// Every check throws on failure so the script exits non-zero.

import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function assert(condition, message) {
  if (!condition) {
    throw new Error(`smoke:dist assertion failed: ${message}`);
  }
}

// --- ESM imports from the built dist via the package self-reference (resolves through exports) ---
const { Mnemosyne, InMemoryStore, asNamespaceId, asEntityId, IDENTITY_DIMENSIONS } = await import(
  "@takk/mnemosyne"
);
const { deriveIdentity, identityDistance } = await import("@takk/mnemosyne/identity");
const { generateSigningKeyPair, verifySnapshotSignature } = await import("@takk/mnemosyne/signing");
const { verifyChain } = await import("@takk/mnemosyne/audit");
const { createMemoryTools } = await import("@takk/mnemosyne/mcp");
const { edgeKvStore } = await import("@takk/mnemosyne/edge");
const node = await import("@takk/mnemosyne/node");

assert(typeof Mnemosyne === "function", "Mnemosyne is exported from the barrel");
assert(typeof InMemoryStore === "function", "InMemoryStore is exported");
assert(typeof node.fileMemoryStore === "function", "node barrel exports fileMemoryStore");

const clock = (() => {
  let t = 0;
  return () => {
    t += 1000;
    return t;
  };
})();

// --- a real remember and recall round trip with versioning ---
const memory = new Mnemosyne({ namespace: asNamespaceId("smoke"), now: clock, audit: true });
const first = await memory.remember({ key: "city", value: "Lisbon", kind: "fact", tags: ["geo"] });
assert(first.version === 1, "first write is version 1");
assert((await memory.get("city")) === "Lisbon", "the value recalls");
const second = await memory.remember({ key: "city", value: "Porto" });
assert(second.version === 2, "second write increments the version");
assert(second.createdAt === first.createdAt, "createdAt is preserved across updates");

// --- shared context window ---
const window = await memory.context().window({ maxRecords: 5 });
assert(window.records.length >= 1, "the shared context returns recent memory");

// --- deterministic identity seed that is stable across a simulated model swap ---
const persona = { entity: asEntityId("atlas"), traits: { tone: "precise", curiosity: 0.8 } };
const underModelA = await deriveIdentity(persona);
const underModelB = await deriveIdentity(persona);
assert(underModelA.dimensions === IDENTITY_DIMENSIONS, "identity has 256 dimensions");
assert(underModelA.fingerprint === underModelB.fingerprint, "identity is stable across a model swap");
assert(identityDistance(underModelA, underModelB) === 0, "drift is zero for an unchanged persona");

// --- tamper-evident audit chain over the access trail ---
const trail = memory.auditTrail();
assert(trail.length >= 3, "the audit trail recorded accesses");
assert((await verifyChain(trail)).valid === true, "the audit chain verifies");
const tampered = trail.map((entry) => ({ ...entry, hash: "broken" }));
assert((await verifyChain(tampered)).valid === false, "a tampered chain fails verification");

// --- Ed25519 sealed snapshot ---
const keyPair = await generateSigningKeyPair();
const sealed = await memory.sealedSnapshot(keyPair);
assert(await verifySnapshotSignature(sealed), "the sealed snapshot verifies");

// --- MCP tool surface ---
const [remember, recall] = createMemoryTools(memory);
assert(remember.name === "mnemosyne_remember", "the remember tool is named");
await remember.handler({ key: "via-mcp", value: 42 });
const view = await recall.handler({ key: "via-mcp" });
assert(view && view.value === 42, "the recall tool returns the value");

// --- edge key-value adapter ---
const kvMap = new Map();
const edgeStore = edgeKvStore({
  get: (k) => Promise.resolve(kvMap.has(k) ? kvMap.get(k) : null),
  put: (k, v) => {
    kvMap.set(k, v);
    return Promise.resolve();
  },
  delete: (k) => {
    kvMap.delete(k);
    return Promise.resolve();
  },
  list: ({ prefix }) =>
    Promise.resolve({
      keys: [...kvMap.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
    }),
});
const edgeMemory = new Mnemosyne({ store: edgeStore, namespace: asNamespaceId("edge") });
await edgeMemory.set("k", "v");
assert((await edgeMemory.get("k")) === "v", "the edge adapter stores and recalls");

// --- snapshot restore round trip ---
const snapshot = await memory.snapshot();
const restored = new Mnemosyne({ namespace: asNamespaceId("smoke"), now: clock });
assert((await restored.restore(snapshot)) >= 1, "a snapshot restores into a fresh store");

// --- CJS require path ---
const cjs = require("@takk/mnemosyne");
assert(typeof cjs.Mnemosyne === "function", "CJS require exposes Mnemosyne");

// --- compiled CLI spawned as a single Node process ---
const help = execFileSync(process.execPath, ["dist/cli/index.js", "--help"], { encoding: "utf8" });
assert(help.includes("mnemosyne"), "CLI --help mentions the binary name");
const version = execFileSync(process.execPath, ["dist/cli/index.js", "--version"], {
  encoding: "utf8",
}).trim();
assert(version === "1.0.0", "CLI --version prints 1.0.0");

console.log("smoke:dist OK");
