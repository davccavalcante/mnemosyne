// Turn on the tamper-evident audit chain and watch every access get recorded into a hash-linked log that detects
// any later edit, reorder, or deletion. Run: `node examples/audited-memory.mjs`.

import { Mnemosyne } from "@takk/mnemosyne";
import { verifyChain } from "@takk/mnemosyne/audit";

const memory = new Mnemosyne({ namespace: "regulated", audit: true });

await memory.remember({ key: "decision/loan-42", value: "approved", author: "underwriter", kind: "fact" });
await memory.recall("decision/loan-42");
await memory.forget("decision/loan-42");

const trail = memory.auditTrail();
console.log("recorded accesses:", trail.map((entry) => entry.event.type).join(", "));
console.log("chain length     :", trail.length);
console.log("chain valid      :", (await verifyChain(trail)).valid);

// Tamper with a single entry and the chain reports exactly where it broke.
const tampered = trail.map((entry, index) =>
  index === 1 ? { ...entry, event: { ...entry.event, type: "remember" } } : entry,
);
const result = await verifyChain(tampered);
console.log(`tampered chain   : valid=${result.valid} brokenAt=${result.brokenAt}`);
