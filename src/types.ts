/**
 * The public type surface of Mnemosyne. Opaque branded identifiers keep namespaces, agents, entities, memories,
 * and sessions from being mixed up at compile time, while the record, query, identity, audit, and snapshot shapes
 * define the contract every store and adapter implements. Nothing here imports a runtime, so the same types
 * describe an in-memory store, an edge key-value backend, and a Node file store identically.
 */

// Type-only import, fully erased at build time, so the core stays node-free at runtime while still naming the
// standard JSON Web Key shape used by the Ed25519 signing layer.
import type { webcrypto } from "node:crypto";

/** A JSON Web Key, the portable serialization of an Ed25519 public or private key. */
export type Jwk = webcrypto.JsonWebKey;

declare const brand: unique symbol;

/** A nominal brand applied to a primitive so two ids of different kinds never assign across each other. */
type Branded<T, B extends string> = T & { readonly [brand]: B };

/** A logical memory namespace, the shared room a pool of agents reads from and writes to. */
export type NamespaceId = Branded<string, "NamespaceId">;
/** The identifier of an agent that authored or accessed a memory. */
export type AgentId = Branded<string, "AgentId">;
/** The stable identifier of a non-human entity whose identity persists across model swaps. */
export type EntityId = Branded<string, "EntityId">;
/** The identifier of a single stored memory record. */
export type MemoryId = Branded<string, "MemoryId">;
/** The identifier of a working session that groups related memories. */
export type SessionId = Branded<string, "SessionId">;

/** Brand a string as a {@link NamespaceId}. */
export function asNamespaceId(value: string): NamespaceId {
  return value as NamespaceId;
}
/** Brand a string as an {@link AgentId}. */
export function asAgentId(value: string): AgentId {
  return value as AgentId;
}
/** Brand a string as an {@link EntityId}. */
export function asEntityId(value: string): EntityId {
  return value as EntityId;
}
/** Brand a string as a {@link MemoryId}. */
export function asMemoryId(value: string): MemoryId {
  return value as MemoryId;
}
/** Brand a string as a {@link SessionId}. */
export function asSessionId(value: string): SessionId {
  return value as SessionId;
}

/**
 * The kind of a memory, which controls how a record is interpreted and queried. `fact` is a stable assertion,
 * `episodic` is an event in time, `semantic` is distilled knowledge, `skill` is a reusable procedure, `persona`
 * carries identity traits, and `scratch` is short-lived working state.
 */
export type MemoryKind = "fact" | "episodic" | "semantic" | "skill" | "persona" | "scratch";

/** The six, ordered, recognized memory kinds, useful for validation and iteration. */
export const MEMORY_KINDS: readonly MemoryKind[] = [
  "fact",
  "episodic",
  "semantic",
  "skill",
  "persona",
  "scratch",
];

/** A JSON-serializable value that a memory can hold. */
export type MemoryValue = string | number | boolean | null | MemoryValue[] | { [key: string]: MemoryValue };

/** A stored memory: a content-addressed, versioned, namespaced unit any agent in the pool can read. */
export interface MemoryRecord {
  /** The unique identifier of this record. */
  readonly id: MemoryId;
  /** The namespace this record belongs to. */
  readonly namespace: NamespaceId;
  /** The agent that authored the current revision. */
  readonly author: AgentId;
  /** The kind of memory. */
  readonly kind: MemoryKind;
  /** The logical key, unique within the namespace, that addresses this memory. */
  readonly key: string;
  /** The stored value. */
  readonly value: MemoryValue;
  /** Free-form tags for retrieval. Always sorted and de-duplicated. */
  readonly tags: readonly string[];
  /** Caller-supplied metadata, never interpreted by the store. */
  readonly metadata: Readonly<Record<string, MemoryValue>>;
  /** Epoch milliseconds when the first revision was created. */
  readonly createdAt: number;
  /** Epoch milliseconds when the current revision was written. */
  readonly updatedAt: number;
  /** Monotonic revision number, starting at 1 for the first write of a key. */
  readonly version: number;
  /** Epoch milliseconds after which the record is considered expired, when a ttl was set. */
  readonly expiresAt: number | undefined;
  /** Optional data-residency tag, for example a region code, never interpreted by the core. */
  readonly residency: string | undefined;
  /** Lowercase hex SHA-256 of the canonical value, the content address. */
  readonly contentHash: string;
}

/** The fields a caller provides to write a memory. Everything else is derived by the store. */
export interface MemoryInput {
  readonly key: string;
  readonly value: MemoryValue;
  readonly kind?: MemoryKind;
  readonly author?: AgentId;
  readonly tags?: readonly string[];
  readonly metadata?: Readonly<Record<string, MemoryValue>>;
  readonly ttlMs?: number;
  readonly residency?: string;
}

/** A filter over stored memories. Every present field narrows the result; absent fields do not constrain. */
export interface MemoryQuery {
  readonly namespace?: NamespaceId;
  readonly author?: AgentId;
  readonly kind?: MemoryKind;
  /** Match records carrying every listed tag. */
  readonly tags?: readonly string[];
  /** Match records whose key starts with this prefix. */
  readonly keyPrefix?: string;
  /** Match records updated at or after this epoch-millisecond instant. */
  readonly since?: number;
  /** Match records updated at or before this epoch-millisecond instant. */
  readonly until?: number;
  /** Cap the number of returned records, applied after deterministic ordering. */
  readonly limit?: number;
  /** Include records whose ttl has elapsed. Off by default. */
  readonly includeExpired?: boolean;
}

/**
 * The pluggable persistence contract. Any backend, in-memory, edge key-value, or Node file, implements this
 * single asynchronous interface, so Mnemosyne is portable across runtimes without changing a line of caller code.
 * Implementations must preserve the records they are given without reinterpreting the value.
 */
export interface MemoryStore {
  /** Persist a record, overwriting any record with the same namespace and id. */
  put(record: MemoryRecord): Promise<void>;
  /** Read a record by namespace and id, or `undefined` when absent. */
  get(namespace: NamespaceId, id: MemoryId): Promise<MemoryRecord | undefined>;
  /** Read the newest record for a logical key in a namespace, or `undefined` when absent. */
  getByKey(namespace: NamespaceId, key: string): Promise<MemoryRecord | undefined>;
  /** Delete a record by namespace and id. Resolves to `true` when a record was removed. */
  delete(namespace: NamespaceId, id: MemoryId): Promise<boolean>;
  /** List records matching the query, in deterministic order (newest update first, then id). */
  list(query?: MemoryQuery): Promise<readonly MemoryRecord[]>;
  /** Remove every record in a namespace and return how many were removed. */
  clear(namespace: NamespaceId): Promise<number>;
}

/** A monotonic clock returning epoch milliseconds. Injectable so writes are deterministic in tests. */
export type Clock = () => number;

/** The fixed dimensionality of every projected identity vector. */
export const IDENTITY_DIMENSIONS = 256;

/** A persona definition: the stable traits that describe a non-human entity, independent of any model. */
export interface PersonaDefinition {
  /** The entity this persona belongs to. */
  readonly entity: EntityId;
  /** Named traits. Values are part of the projection, so changing a value changes the vector deterministically. */
  readonly traits: Readonly<Record<string, MemoryValue>>;
  /** Optional persona revision, folded into the projection so revisions get distinct, stable vectors. */
  readonly version?: number;
}

/** A projected identity: a fixed-length vector plus its fingerprint, reproducible byte for byte. */
export interface Identity {
  /** The entity this identity describes. */
  readonly entity: EntityId;
  /** The projected persona vector, of length {@link IDENTITY_DIMENSIONS}, each component in `[-1, 1]`. */
  readonly vector: readonly number[];
  /** Lowercase hex SHA-256 of the canonical vector, a compact stable identity fingerprint. */
  readonly fingerprint: string;
  /** The vector length, always {@link IDENTITY_DIMENSIONS}, recorded for forward compatibility. */
  readonly dimensions: number;
}

/** The kind of access recorded on the tamper-evident audit chain. */
export type MemoryEventType = "remember" | "recall" | "forget" | "snapshot" | "restore";

/** A single recorded memory-access event, before it is linked into the chain. */
export interface MemoryEvent {
  /** Zero-based position of the event in its chain. */
  readonly sequence: number;
  /** What kind of access this was. */
  readonly type: MemoryEventType;
  /** The namespace the access touched. */
  readonly namespace: NamespaceId;
  /** The agent that performed the access, when known. */
  readonly agent: AgentId | undefined;
  /** The logical key touched, when applicable. */
  readonly key: string | undefined;
  /** The record id touched, when applicable. */
  readonly memoryId: MemoryId | undefined;
  /** Epoch milliseconds the access occurred. */
  readonly at: number;
  /** Lowercase hex SHA-256 of the canonical event payload. */
  readonly payloadHash: string;
}

/** A chain entry: an event plus the hash linkage that makes the log tamper-evident. */
export interface AuditEntry {
  /** The recorded event. */
  readonly event: MemoryEvent;
  /** The hash of the previous entry, or a fixed genesis string for the first entry. */
  readonly previousHash: string;
  /** Lowercase hex SHA-256 over the canonical event and `previousHash`. */
  readonly hash: string;
}

/** The result of verifying an audit chain. */
export interface ChainVerification {
  /** Whether every linkage and hash is intact. */
  readonly valid: boolean;
  /** The number of entries inspected. */
  readonly length: number;
  /** The zero-based index of the first broken entry, or `undefined` when the chain is intact. */
  readonly brokenAt: number | undefined;
  /** A human-readable reason when invalid, or `undefined` when intact. */
  readonly reason: string | undefined;
}

/** A portable, point-in-time export of memories that can be moved between stores and infrastructures. */
export interface MemorySnapshot {
  /** The snapshot format version. */
  readonly version: number;
  /** The namespace exported, or `undefined` for a multi-namespace export. */
  readonly namespace: NamespaceId | undefined;
  /** Epoch milliseconds the snapshot was taken. */
  readonly exportedAt: number;
  /** The exported records, in deterministic order. */
  readonly records: readonly MemoryRecord[];
}

/** An Ed25519 key pair exported as JSON Web Keys, so it is portable and serializable. */
export interface SigningKeyPair {
  /** The public verifying key, as a JSON Web Key. */
  readonly publicKey: Jwk;
  /** The private signing key, as a JSON Web Key. Keep this secret. */
  readonly privateKey: Jwk;
}

/** A snapshot bound to an Ed25519 signature over its canonical bytes. */
export interface SignedSnapshot {
  /** The signed snapshot. */
  readonly snapshot: MemorySnapshot;
  /** Unpadded base64url Ed25519 signature over the canonical snapshot. */
  readonly signature: string;
  /** The public verifying key, as a JSON Web Key. */
  readonly publicKey: Jwk;
  /** The signature algorithm, always `Ed25519`. */
  readonly algorithm: "Ed25519";
  /** Epoch milliseconds the snapshot was signed. */
  readonly signedAt: number;
}

/** How a matched field is masked. `redact` replaces it, `hash` substitutes a stable digest, `partial` keeps edges. */
export type MaskStrategy = "redact" | "hash" | "partial";

/** A single masking rule, matched either against a field key or against the stringified value. */
export interface MaskRule {
  /** Whether `pattern` matches the field key or the field value. */
  readonly match: "key" | "value";
  /** A regular-expression source string applied to the chosen target. */
  readonly pattern: string;
  /** The transformation applied to a matched field. */
  readonly strategy: MaskStrategy;
}

/** A masking and residency policy applied to records before they leave the boundary. */
export interface MaskingPolicy {
  /** The ordered rules. The first matching rule for a field wins. */
  readonly rules: readonly MaskRule[];
  /** An optional residency tag stamped onto masked records. */
  readonly residency?: string;
}
