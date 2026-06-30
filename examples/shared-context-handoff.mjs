// A pool of agents shares one namespace. One agent writes findings, another recalls them and continues, with no
// state lost at the handoff. Run: `node examples/shared-context-handoff.mjs`.

import { Mnemosyne } from "@takk/mnemosyne";

const memory = new Mnemosyne({ namespace: "investigation" });

// The researcher agent records what it learned.
const researcher = memory;
await researcher.remember({ key: "finding/root-cause", value: "stale cache key", author: "researcher", kind: "semantic" });
await researcher.remember({ key: "finding/scope", value: ["api", "edge"], author: "researcher", kind: "semantic" });

// The shared context exposes everything the namespace holds, newest first.
const context = memory.context();
console.log("contributors:", await context.contributors());

// Hand the baton to the fixer agent, carrying the shared records as a typed bundle.
const handoff = await context.handoff("researcher", "fixer", Date.now());
console.log(`handoff from ${handoff.from} to ${handoff.to}: ${handoff.records.length} records`);

// The fixer recalls the shared finding and acts on it, no re-derivation needed.
const rootCause = await memory.recall("finding/root-cause");
console.log(`fixer reads root cause -> ${rootCause?.value}`);
