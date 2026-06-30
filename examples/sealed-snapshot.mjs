// Export memory as a portable snapshot, sign it with Ed25519, move it between infrastructures, and verify it was
// not altered in transit. Run: `node examples/sealed-snapshot.mjs`.

import { Mnemosyne } from "@takk/mnemosyne";
import { generateSigningKeyPair, verifySnapshotSignature } from "@takk/mnemosyne/signing";

const source = new Mnemosyne({ namespace: "vault" });
await source.remember({ key: "policy/retention", value: "90d", kind: "fact" });
await source.remember({ key: "policy/residency", value: "eu", kind: "fact" });

// Seal the snapshot with a signing key the holder controls.
const keyPair = await generateSigningKeyPair();
const sealed = await source.sealedSnapshot(keyPair);
console.log(`sealed ${sealed.snapshot.records.length} records, signed at ${sealed.signedAt}`);
console.log(`signature valid: ${await verifySnapshotSignature(sealed)}`);

// Move the snapshot to a new infrastructure and restore it.
const destination = new Mnemosyne({ namespace: "vault" });
const restored = await destination.restore(sealed.snapshot);
console.log(`restored ${restored} records on the destination`);
console.log(`retention -> ${await destination.get("policy/retention")}`);

// Any alteration in transit is detectable.
const tampered = { ...sealed, snapshot: { ...sealed.snapshot, exportedAt: 0 } };
console.log(`tampered snapshot valid: ${await verifySnapshotSignature(tampered)}`);
