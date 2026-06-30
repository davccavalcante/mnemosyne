# @takk/mnemosyne - Technical Specification

**Version:** 1.0.0
**Status:** Stable
**License:** Apache-2.0

This document is the binding contract between `@takk/mnemosyne` and its consumers. Behavior described here is covered by SemVer: breaking changes require a major version bump and a deprecation cycle (see [SEMVER POLICY](#52-semver-policy)).

---

## 1. Purpose

Mnemosyne is a universal, zero-runtime-dependency library and CLI that gives a pool of Massive Intelligence (IM) agents one persistent, portable, shared memory, so that any agent reads and writes the same durable state and a non-human entity keeps a stable identity across a change of model, on infrastructure you control. It does this by, transparently:

- **Storing** memory as a namespaced, versioned, content-addressed record in a pluggable store: an in-memory reference, an edge key-value backend, a Node file, or any backend bridged through a minimal key-value interface.
- **Sharing** a namespace as the room a pool of agents reads and writes, with a budgeted context window and a typed handoff that passes the baton between agents without losing state.
- **Projecting** a persona to a deterministic 256-dimensional identity seed seeded only by the canonical persona, so the seed is byte-for-byte stable across model swaps (it fingerprints the persona definition, it is not a behavioral guarantee about the model) and persona-definition drift is a measurable distance.
- **Masking** sensitive fields deterministically with redact, hash, and partial strategies, and tagging records with a data residency before they cross a boundary.
- **Sealing** every access into a tamper-evident SHA-256 hash chain, and exporting a namespace as an Ed25519-signed snapshot that moves between infrastructures.
- **Exposing** memory as a Model Context Protocol resource and tool set, so any agent runtime can remember and recall through the protocol it already speaks.

It is library-shaped, not service-shaped. There is no central server, no SaaS dependency, no SDK lock-in. The core never speaks a provider API and never reaches the network; it is memory logic over a pluggable store, which keeps it node-free and runnable in Node, edge runtimes, and the browser. It is the open, portable memory layer for Massive Intelligence (IM) systems.

---

## 2. Public surface

### 2.1 Entry points

Each subpath is independently importable and dual ESM and CJS with type definitions.

| Specifier | Exports |
| --- | --- |
| `@takk/mnemosyne` | The node-free barrel re-exporting record, store, identity, context, masking, audit, signing, MCP, adapter, and the facade. |
| `@takk/mnemosyne/mnemosyne` | `Mnemosyne`, `createMnemosyne`, `MnemosyneOptions`, `SNAPSHOT_VERSION`. |
| `@takk/mnemosyne/record` | `createRecord`, `normalizeKey`, `normalizeTags`, `contentHashOf`, `deriveMemoryId`, `isExpired`, `isMemoryKind`, `assertNamespace`. |
| `@takk/mnemosyne/store` | `InMemoryStore`, `inMemoryStore`, `matchesQuery`, `orderRecords`. |
| `@takk/mnemosyne/identity` | `projectPersona`, `deriveIdentity`, `fingerprintOf`, `identityDistance`, `identitySimilarity`, `identityMatches`, `definePersona`. |
| `@takk/mnemosyne/context` | `SharedContext`, `sharedContext`, `WindowOptions`, `ContextWindow`, `Handoff`. |
| `@takk/mnemosyne/masking` | `maskValue`, `maskRecord`, `maskRecords`. |
| `@takk/mnemosyne/audit` | `AuditChain`, `verifyChain`, `hashEntry`, `GENESIS_HASH`, `EventInput`. |
| `@takk/mnemosyne/signing` | `generateSigningKeyPair`, `signSnapshot`, `verifySnapshotSignature`, `SignOptions`. |
| `@takk/mnemosyne/mcp` | `createRememberTool`, `createRecallTool`, `createQueryTool`, `createMemoryTools`, `createMemoryResource`. |
| `@takk/mnemosyne/adapter` | `kvMemoryStore`, `KvBackend`, `personaGuard`, `PersonaGuardResult`, `rememberConversation`, `ChatMessage`. |
| `@takk/mnemosyne/edge` | `edgeKvStore`, `EdgeKvNamespace`, plus the re-exported node-free core. |
| `@takk/mnemosyne/node` | `fileMemoryStore`, plus the re-exported node-free core. |

### 2.2 Core API

```ts
class Mnemosyne {
  constructor(options?: MnemosyneOptions);
  get scope(): NamespaceId;
  get auditing(): boolean;
  remember(input: MemoryInput): Promise<MemoryRecord>;
  set(key: string, value: MemoryValue): Promise<MemoryRecord>;
  recall(key: string): Promise<MemoryRecord | undefined>;
  get(key: string): Promise<MemoryValue | undefined>;
  has(key: string): Promise<boolean>;
  query(query?: MemoryQuery): Promise<readonly MemoryRecord[]>;
  forget(key: string): Promise<boolean>;
  context(): SharedContext;
  withNamespace(namespace: NamespaceId): Mnemosyne;
  snapshot(): Promise<MemorySnapshot>;
  sealedSnapshot(keyPair: SigningKeyPair): Promise<SignedSnapshot>;
  restore(snapshot: MemorySnapshot): Promise<number>;
  auditTrail(): readonly AuditEntry[];
}

interface MnemosyneOptions {
  readonly store?: MemoryStore;
  readonly namespace?: NamespaceId;
  readonly agent?: AgentId;
  readonly now?: Clock;
  readonly audit?: boolean;
}
```

The store contract every backend implements:

```ts
interface MemoryStore {
  put(record: MemoryRecord): Promise<void>;
  get(namespace: NamespaceId, id: MemoryId): Promise<MemoryRecord | undefined>;
  getByKey(namespace: NamespaceId, key: string): Promise<MemoryRecord | undefined>;
  delete(namespace: NamespaceId, id: MemoryId): Promise<boolean>;
  list(query?: MemoryQuery): Promise<readonly MemoryRecord[]>;
  clear(namespace: NamespaceId): Promise<number>;
}
```

The deterministic identity:

```ts
const IDENTITY_DIMENSIONS = 256;
function projectPersona(persona: PersonaDefinition): Promise<readonly number[]>;
function deriveIdentity(persona: PersonaDefinition): Promise<Identity>;
function identityDistance(a: Identity, b: Identity): number; // [0, 2], 0 means unchanged
function identityMatches(a: Identity, b: Identity, tolerance?: number): boolean;
```

### 2.3 Records, identities, snapshots, and the audit chain

A `MemoryRecord` carries `id`, `namespace`, `author`, `kind` (`fact`, `episodic`, `semantic`, `skill`, `persona`, `scratch`), `key`, `value`, sorted `tags`, `metadata`, `createdAt`, `updatedAt`, a monotonic `version`, an optional `expiresAt`, an optional `residency`, and a SHA-256 `contentHash`. Identifiers (`NamespaceId`, `AgentId`, `EntityId`, `MemoryId`, `SessionId`) are opaque branded strings constructed with the `as*` helpers. An `Identity` carries the `entity`, the 256-component `vector`, a hex `fingerprint`, and `dimensions`. A `MemorySnapshot` carries a `version`, an optional `namespace`, an `exportedAt`, and the `records`. A `SignedSnapshot` adds a base64url Ed25519 `signature`, the `publicKey`, the `algorithm` (`Ed25519`), and `signedAt`.

### 2.4 Error model

Every fault is a `MnemosyneError` with a stable machine-readable `code` and an optional `details` bag. Codes: `INVALID_CONFIG`, `INVALID_RECORD`, `INVALID_KEY`, `INVALID_NAMESPACE`, `INVALID_QUERY`, `INVALID_IDENTITY`, `INVALID_PERSONA`, `INVALID_CONTEXT`, `INVALID_MASK`, `INVALID_SNAPSHOT`, `INVALID_SIGNATURE`, `INVALID_STATE`, `NOT_FOUND`, `NUMERIC`. Use `isMnemosyneError(value)` to narrow. Signature and chain verification never throw on a bad signature; they return `false` or an invalid result so callers branch on the outcome.

### 2.5 Audit events

An audit event records a `sequence`, a `type` (`remember`, `recall`, `forget`, `snapshot`, `restore`), the `namespace`, the optional `agent`, `key`, and `memoryId`, the instant `at`, and a `payloadHash`. A chain entry binds the event to a `previousHash` and a `hash`. The first entry follows `GENESIS_HASH`.

---

## 3. Architecture

### 3.1 The store

A pluggable `MemoryStore` is the single persistence seam. `InMemoryStore` is the pure reference. `kvMemoryStore` adapts any minimal async key-value backend and reuses the exact `matchesQuery` and `orderRecords` of the reference, so every backend lists in the same deterministic order, newest update first, then version, then id.

### 3.2 Content addressing and versioning

A record's `contentHash` is the SHA-256 of its canonical value, and its `id` is derived from the namespace, key, and version, so writes are reproducible under an injected clock. Re-writing a key increments its version while preserving the original `createdAt`.

### 3.3 Deterministic identity

A persona projects to 256 components by seeding an SHA-256 counter-mode expansion (eight 32-byte blocks) with the canonical persona, mapping each byte to `[-1, 1]`, rounded to a fixed precision. The projection never depends on a model, so it is byte-for-byte reproducible and the seed is stable across model swaps. The vector fingerprints the persona definition; it does not measure model behavior, and `identityDistance` therefore detects edits to the persona, not a model responding differently under the same persona.

### 3.4 Shared context

`SharedContext` scopes a store to a namespace and offers `recent`, `ofKind`, a budgeted `window`, `contributors`, and a typed `handoff`.

### 3.5 Masking and residency

Masking traverses a value, applies key rules to whole fields and value rules to scalar leaves, and supports `redact`, `hash` (SHA-256, so the same value maps to the same digest), and `partial`. A policy can stamp a `residency` tag.

### 3.6 Audit and signing

The audit chain hashes each event with the previous hash; verification reports the first break. Snapshots are signed with Ed25519 over Web Crypto, with the public key embedded for later verification.

### 3.7 MCP and adapters

`createMemoryTools` returns the `mnemosyne_remember`, `mnemosyne_recall`, and `mnemosyne_query` tools, and `createMemoryResource` returns a readable `mnemosyne://<namespace>` resource. `personaGuard` checks identity-seed stability across a model swap, comparing persona fingerprints, and `rememberConversation` records a chat transcript as ordered episodic memory.

### 3.8 Runtimes

The core is node-free. `@takk/mnemosyne/edge` adapts a Cloudflare Workers KV namespace; `@takk/mnemosyne/node` provides a file-backed store and is the only surface that imports `node:fs`.

---

## 4. Operational characteristics

- The core makes no network calls and has zero required runtime dependencies.
- All cryptography is Web Crypto: SHA-256 for content hashing and the audit chain, Ed25519 for snapshot signatures.
- Identity projection is deterministic and allocation-bounded: a fixed 256-component vector per persona.
- The in-memory store is O(1) for `get`, `getByKey`, `put`, and `delete`, and O(n) for `list` over the scanned namespace.
- Writes and audit entries are deterministic under an injected clock, so tests are reproducible.
- The facade serializes the read-modify-write of a single key per store, so a pool of agents sharing one store in a single process never loses a concurrent write to the same key; the audit chain serializes its appends so concurrent appends stay linked. Cross-process concurrency is out of scope for the bundled stores and requires a backend with transactions or locking.

---

## 5. Stability promise

### 5.1 What counts as the public API

The exported functions, classes, and types of every entry point in 2.1, the `MnemosyneError` codes, the CLI commands and exit codes, the snapshot format version, and the on-disk shape of a signed snapshot and an audit chain.

### 5.2 SemVer policy

Additive changes are minor. Breaking changes to any of 5.1 require a major bump and a deprecation cycle. The 256-dimensional identity projection is part of the contract: a change that alters an existing persona's vector is breaking.

### 5.3 Deprecation policy

A deprecated symbol is marked in types and docs for at least one minor cycle before removal in a major release.

### 5.4 License and provenance invariants

Apache-2.0. Every npm release carries an SLSA provenance attestation and is published through a two-step, review-required CI/CD flow.

---

## 6. CLI

The `mnemosyne` binary persists to a Node file store by default.

### 6.1 `remember <key> <value>`

Store a memory. The value is parsed as JSON, or kept as a string. Flags: `--kind`, `--tags`, `--author`, `--namespace`, `--store`.

### 6.2 `recall <key>` and `forget <key>`

Print or delete the memory for a key. Exit 10 when absent.

### 6.3 `query`

List memories. Flags: `--kind`, `--prefix`, `--limit`, `--namespace`.

### 6.4 `identity <entity> <traits-json>`

Derive the deterministic 256-dimensional identity for a persona, printing its fingerprint. Flag: `--version`.

### 6.5 `snapshot`, `restore <file>`, `keygen`, `audit-verify <file>`

Export a snapshot, restore one, generate an Ed25519 key pair, and verify a tamper-evident audit chain.

### 6.6 Exit codes

`0` success, `2` usage error, `10` not found, `20` invalid input, `21` verification failed.

---

## 7. Runtime expectations

- Node.js >= 20, modern browsers, Cloudflare Workers, Vercel Edge, Deno, and Bun for the node-free entry points.
- `@takk/mnemosyne/node` requires a Node runtime with `node:fs`.
- Web Crypto (`globalThis.crypto.subtle`) must be available for identity, signing, and the audit chain.

---

## 8. Test surface

141 tests across 16 suites cover canonicalization, the numeric and identity math, the record model, the store and query engine, the shared context, masking, the audit chain (including concurrency), Ed25519 signing, the facade (including concurrent same-key writes), the MCP tools, the adapters, the edge store, the Node file store (including concurrency), and the CLI. The suite is green on Node 20, 22, and 24, with a `smoke:dist` check exercising the compiled ESM and CJS artifacts and the CLI as a single Node process.

---

## 9. Non-goals (in 1.0)

- No bundled vector database, embedding model, or semantic-search index.
- No hosted service, multi-region sync, or network transport.
- No automatic summarization or compaction of long histories.
