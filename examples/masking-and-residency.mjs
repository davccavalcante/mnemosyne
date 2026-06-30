// Apply a masking and residency policy before memory leaves a trust boundary. Sensitive fields are redacted,
// hashed, or partially masked, deterministically, so masked records stay joinable without revealing plaintext.
// Run: `node examples/masking-and-residency.mjs`.

import { Mnemosyne } from "@takk/mnemosyne";
import { maskRecord } from "@takk/mnemosyne/masking";

const memory = new Mnemosyne({ namespace: "crm" });
const record = await memory.remember({
  key: "contact/42",
  value: { name: "Ada", email: "ada@example.com", token: "sk-secret-value" },
  metadata: { ssn: "123-45-6789" },
});

const policy = {
  rules: [
    { match: "value", pattern: "@", strategy: "hash" },
    { match: "key", pattern: "token", strategy: "partial" },
    { match: "key", pattern: "ssn", strategy: "redact" },
  ],
  residency: "eu",
};

const masked = await maskRecord(record, policy);
console.log("masked value   :", JSON.stringify(masked.value));
console.log("masked metadata:", JSON.stringify(masked.metadata));
console.log("residency      :", masked.residency);

// The same email always hashes to the same digest, so masked records remain joinable.
const again = await maskRecord(record, policy);
console.log("deterministic  :", masked.value.email === again.value.email);
