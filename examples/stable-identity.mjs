// The signature feature: a persona projects to the same 256-dimensional identity seed byte for byte, so an agent
// that swaps GPT for Claude keeps the same persona fingerprint and the drift is exactly zero. This is a
// fingerprint of the persona definition, not a claim about how a different model behaves. Run:
// `node examples/stable-identity.mjs`.

import { deriveIdentity, identityDistance, definePersona } from "@takk/mnemosyne/identity";
import { personaGuard } from "@takk/mnemosyne/adapter";

const persona = definePersona("atlas", {
  tone: "precise",
  curiosity: 0.8,
  domain: "engineering",
  values: ["accuracy", "transparency"],
});

// Two independent derivations stand in for the same persona projected under two different models.
const underGpt = await deriveIdentity(persona);
const underClaude = await deriveIdentity(persona);

console.log(`dimensions      : ${underGpt.dimensions}`);
console.log(`fingerprint GPT : ${underGpt.fingerprint.slice(0, 16)}...`);
console.log(`fingerprint Claude: ${underClaude.fingerprint.slice(0, 16)}...`);
console.log(`identical       : ${underGpt.fingerprint === underClaude.fingerprint}`);
console.log(`drift           : ${identityDistance(underGpt, underClaude)}`);

// The persona guard turns this into a one-call check across a model swap.
const guard = await personaGuard(underGpt, persona);
console.log(`persona stable  : ${guard.stable} (distance ${guard.distance})`);

// Change a single trait and the identity moves, measurably.
const drifted = await deriveIdentity(definePersona("atlas", { tone: "playful", curiosity: 0.1, domain: "art" }));
console.log(`after trait edit: drift ${identityDistance(underGpt, drifted)}`);
