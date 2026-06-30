/**
 * The Mnemosyne facade, the surface most callers use. It wraps any {@link MemoryStore} with namespaced,
 * versioned, content-addressed writes, a shared context for a pool of agents, portable snapshots, and an optional
 * tamper-evident audit chain of every access. A clock is injectable so writes and audit entries are fully
 * deterministic in tests. The core carries no runtime dependency: the same facade runs on an in-memory store, an
 * edge key-value backend, or a Node file store without a line of caller change.
 */

import { AuditChain } from "../audit";
import { SharedContext } from "../context";
import { invariant } from "../errors";
import { createRecord } from "../record";
import { signSnapshot } from "../signing";
import { InMemoryStore } from "../store";
import type { AuditEntry } from "../types";
import {
  type AgentId,
  asNamespaceId,
  type Clock,
  type MemoryId,
  type MemoryInput,
  type MemoryQuery,
  type MemoryRecord,
  type MemorySnapshot,
  type MemoryStore,
  type MemoryValue,
  type NamespaceId,
  type SignedSnapshot,
  type SigningKeyPair,
} from "../types";

/** The snapshot format version this build reads and writes. */
export const SNAPSHOT_VERSION = 1;
const DEFAULT_NAMESPACE = asNamespaceId("default");

// Per-store, per-key write chains so a pool of agents sharing one store in one process serializes the
// read-modify-write of a single key. Without this, two concurrent remember() calls on the same key both read the
// same prior version, derive the same record id, and the second silently overwrites the first. Keyed by the store
// instance (via a WeakMap so a discarded store is garbage-collected) and then by `namespace::key`. Cross-process
// concurrency is out of scope here; that requires a backend with transactions or locking.
const storeKeyChains = new WeakMap<MemoryStore, Map<string, Promise<unknown>>>();

function serializeByKey<T>(store: MemoryStore, key: string, work: () => Promise<T>): Promise<T> {
  let chains = storeKeyChains.get(store);
  if (chains === undefined) {
    chains = new Map();
    storeKeyChains.set(store, chains);
  }
  const previous = chains.get(key) ?? Promise.resolve();
  const next = previous.then(work, work);
  chains.set(
    key,
    next.then(
      () => undefined,
      () => undefined,
    ),
  );
  return next;
}

/** Construction options for a {@link Mnemosyne} instance. */
export interface MnemosyneOptions {
  /** The backing store. Defaults to a fresh in-memory store. */
  readonly store?: MemoryStore;
  /** The namespace this instance reads and writes by default. Defaults to `default`. */
  readonly namespace?: NamespaceId;
  /** The default author stamped on writes that do not name one. */
  readonly agent?: AgentId;
  /** An injectable clock returning epoch milliseconds. Defaults to `Date.now`. */
  readonly now?: Clock;
  /** Record every access on a tamper-evident audit chain. Off by default. */
  readonly audit?: boolean;
}

/** The high-level memory facade. */
export class Mnemosyne {
  private readonly store: MemoryStore;
  private readonly namespace: NamespaceId;
  private readonly agent: AgentId | undefined;
  private readonly now: Clock;
  private readonly chain: AuditChain | undefined;

  constructor(options: MnemosyneOptions = {}, internalChain?: AuditChain) {
    this.store = options.store ?? new InMemoryStore(options.now === undefined ? {} : { now: options.now });
    this.namespace = options.namespace ?? DEFAULT_NAMESPACE;
    this.agent = options.agent;
    this.now = options.now ?? (() => Date.now());
    this.chain = internalChain ?? (options.audit === true ? new AuditChain() : undefined);
  }

  /** The namespace this instance is bound to. */
  get scope(): NamespaceId {
    return this.namespace;
  }

  /** Whether this instance is recording an audit chain. */
  get auditing(): boolean {
    return this.chain !== undefined;
  }

  private async record(
    type: Parameters<AuditChain["append"]>[0]["type"],
    fields: { readonly key?: string; readonly memoryId?: MemoryId; readonly agent?: AgentId },
  ): Promise<void> {
    if (this.chain === undefined) {
      return;
    }
    await this.chain.append({
      type,
      namespace: this.namespace,
      at: this.now(),
      ...(fields.agent !== undefined ? { agent: fields.agent } : {}),
      ...(fields.key !== undefined ? { key: fields.key } : {}),
      ...(fields.memoryId !== undefined ? { memoryId: fields.memoryId } : {}),
    });
  }

  /**
   * Write a memory. The version is derived from any existing record for the key, so successive writes of a key
   * increment its version while preserving its original `createdAt`. Returns the stored record.
   */
  async remember(input: MemoryInput): Promise<MemoryRecord> {
    const author = input.author ?? this.agent;
    const key = input.key.trim();
    // Serialize the read-modify-write per key so two concurrent writers cannot both read the same prior version and
    // lose one update at the same derived id.
    return serializeByKey(this.store, `${this.namespace}::${key}`, async () => {
      const existing = await this.store.getByKey(this.namespace, key);
      const version = existing === undefined ? 1 : existing.version + 1;
      const resolvedInput: MemoryInput = author === undefined ? input : { ...input, author };
      const record = await createRecord({
        namespace: this.namespace,
        input: resolvedInput,
        now: this.now(),
        version,
        ...(existing !== undefined ? { createdAt: existing.createdAt } : {}),
      });
      await this.store.put(record);
      await this.record("remember", { key: record.key, memoryId: record.id, agent: record.author });
      return record;
    });
  }

  /** A terse write of a plain value under a key, returning the stored record. */
  async set(key: string, value: MemoryValue): Promise<MemoryRecord> {
    return this.remember({ key, value });
  }

  /** Read the newest record for a key, or `undefined` when absent. Records an audit recall when auditing. */
  async recall(key: string): Promise<MemoryRecord | undefined> {
    const record = await this.store.getByKey(this.namespace, key.trim());
    await this.record("recall", {
      key: key.trim(),
      ...(record !== undefined ? { memoryId: record.id } : {}),
    });
    return record;
  }

  /** Read just the value for a key, or `undefined` when absent. */
  async get(key: string): Promise<MemoryValue | undefined> {
    const record = await this.recall(key);
    return record?.value;
  }

  /** Whether a non-expired memory exists for a key. */
  async has(key: string): Promise<boolean> {
    const record = await this.store.getByKey(this.namespace, key.trim());
    return record !== undefined;
  }

  /** List records matching a query, scoped to this instance's namespace unless the query overrides it. */
  async query(query: MemoryQuery = {}): Promise<readonly MemoryRecord[]> {
    return this.store.list({ namespace: this.namespace, ...query });
  }

  /** Delete the record for a key. Returns whether a record was removed. Records an audit forget when auditing. */
  async forget(key: string): Promise<boolean> {
    const trimmed = key.trim();
    // Share the same per-key critical section as remember, so a concurrent remember and forget on one key do not
    // interleave their read-modify-write.
    return serializeByKey(this.store, `${this.namespace}::${trimmed}`, async () => {
      const record = await this.store.getByKey(this.namespace, trimmed);
      if (record === undefined) {
        await this.record("forget", { key: trimmed });
        return false;
      }
      const removed = await this.store.delete(this.namespace, record.id);
      await this.record("forget", { key: record.key, memoryId: record.id });
      return removed;
    });
  }

  /** A shared context view over this instance's namespace. */
  context(): SharedContext {
    return new SharedContext(this.store, this.namespace);
  }

  /** A second facade bound to a different namespace, sharing the same store and audit chain. */
  withNamespace(namespace: NamespaceId): Mnemosyne {
    // Pass the existing chain through the internal constructor parameter so a multi-namespace deployment keeps a
    // single tamper-evident log, without exposing the private field.
    return new Mnemosyne(
      {
        store: this.store,
        namespace,
        ...(this.agent !== undefined ? { agent: this.agent } : {}),
        now: this.now,
      },
      this.chain,
    );
  }

  /** Export a portable, deterministic snapshot of this namespace. */
  async snapshot(): Promise<MemorySnapshot> {
    const records = await this.store.list({ namespace: this.namespace });
    const snapshot: MemorySnapshot = {
      version: SNAPSHOT_VERSION,
      namespace: this.namespace,
      exportedAt: this.now(),
      records,
    };
    await this.record("snapshot", {});
    return snapshot;
  }

  /** Export and Ed25519-sign a snapshot in one step, for tamper-evident transfer between infrastructures. */
  async sealedSnapshot(keyPair: SigningKeyPair): Promise<SignedSnapshot> {
    const snapshot = await this.snapshot();
    return signSnapshot(snapshot, keyPair, { signedAt: this.now() });
  }

  /** Import a snapshot into this instance's store, returning the number of records restored. */
  async restore(snapshot: MemorySnapshot): Promise<number> {
    invariant(
      snapshot.version === SNAPSHOT_VERSION,
      "INVALID_SNAPSHOT",
      `unsupported snapshot version: ${snapshot.version}`,
      { version: snapshot.version },
    );
    let restored = 0;
    for (const record of snapshot.records) {
      await this.store.put({ ...record, namespace: this.namespace });
      restored += 1;
    }
    await this.record("restore", {});
    return restored;
  }

  /** The audit chain entries recorded so far, or an empty array when auditing is off. */
  auditTrail(): readonly AuditEntry[] {
    return this.chain === undefined ? [] : this.chain.toArray();
  }
}

/** Construct a {@link Mnemosyne} instance. A named alternative to `new` for ergonomic call sites. */
export function createMnemosyne(options: MnemosyneOptions = {}): Mnemosyne {
  return new Mnemosyne(options);
}
