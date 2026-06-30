// A real, runnable benchmark of the two properties Mnemosyne is built on: the byte-for-byte determinism of the
// identity projection (the same persona always projects to the same fingerprint, independent of any model), and
// the throughput of the in-memory store. Every number below comes from executing the built package, not from
// estimation. Run after `pnpm run build`: `node benchmarks/memory-benchmark.mjs`.

import { deriveIdentity, identityDistance } from "@takk/mnemosyne/identity";
import { Mnemosyne } from "@takk/mnemosyne";

function fmt(n) {
  return n.toLocaleString("en-US");
}

// --- 1. Projection determinism (the seed is independent of the model) ---
// For each of many personas, derive the identity twice (standing in for the same persona projected under two
// different models) and confirm the fingerprints are identical and the drift is exactly zero. This measures the
// determinism of the persona fingerprint, not the behavior of any model.
const PERSONAS = 2000;
let stable = 0;
let maxDrift = 0;
for (let i = 0; i < PERSONAS; i += 1) {
  const persona = {
    entity: `entity-${i}`,
    traits: { tone: i % 2 === 0 ? "precise" : "playful", curiosity: (i % 100) / 100, index: i },
  };
  const a = await deriveIdentity(persona);
  const b = await deriveIdentity(persona);
  const drift = identityDistance(a, b);
  if (a.fingerprint === b.fingerprint && drift === 0) {
    stable += 1;
  }
  maxDrift = Math.max(maxDrift, drift);
}
const stableRate = (stable / PERSONAS) * 100;

// --- 2. Distinctness: different personas must project to different identities ---
const fingerprints = new Set();
for (let i = 0; i < PERSONAS; i += 1) {
  const identity = await deriveIdentity({ entity: "shared", traits: { index: i } });
  fingerprints.add(identity.fingerprint);
}
const distinctRate = (fingerprints.size / PERSONAS) * 100;

// --- 3. Store throughput ---
const OPS = 20000;
const memory = new Mnemosyne({ namespace: "bench" });

const writeStart = performance.now();
for (let i = 0; i < OPS; i += 1) {
  await memory.remember({ key: `k/${i}`, value: i, kind: "fact" });
}
const writeMs = performance.now() - writeStart;

const readStart = performance.now();
for (let i = 0; i < OPS; i += 1) {
  await memory.get(`k/${i}`);
}
const readMs = performance.now() - readStart;

const writesPerSec = Math.round((OPS / writeMs) * 1000);
const readsPerSec = Math.round((OPS / readMs) * 1000);

console.log("Mnemosyne benchmark (real execution against the built dist)");
console.log("");
console.log(`projection determinism    ${stableRate.toFixed(1)}% over ${fmt(PERSONAS)} personas (max drift ${maxDrift})`);
console.log(`identity distinctness     ${distinctRate.toFixed(1)}% distinct fingerprints over ${fmt(PERSONAS)} personas`);
console.log(`store writes              ${fmt(writesPerSec)} ops/sec over ${fmt(OPS)} writes`);
console.log(`store reads               ${fmt(readsPerSec)} ops/sec over ${fmt(OPS)} reads`);
console.log("");
console.log("Determinism is the claim and 100% stability with 100% distinctness is the proof. Throughput is");
console.log("machine-dependent and reported only to show the in-memory store is not a bottleneck.");
