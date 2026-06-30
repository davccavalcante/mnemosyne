// The smallest useful program: write a memory, then read it back, with automatic versioning. Run:
// `node examples/remember-and-recall.mjs`.

import { Mnemosyne } from "@takk/mnemosyne";

const memory = new Mnemosyne({ namespace: "onboarding" });

await memory.remember({ key: "user/name", value: "Ada", kind: "fact", tags: ["profile"] });
await memory.remember({ key: "user/goal", value: "ship a multi-agent system", kind: "fact" });

console.log(`name -> ${await memory.get("user/name")}`);
console.log(`goal -> ${await memory.get("user/goal")}`);

// A second write of the same key creates a new version while keeping the original creation time.
const updated = await memory.remember({ key: "user/name", value: "Ada Lovelace" });
console.log(`name -> ${await memory.get("user/name")} (version ${updated.version})`);
