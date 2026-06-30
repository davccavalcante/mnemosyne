/**
 * The in-memory reference store and the query engine every backend shares. `InMemoryStore` keeps records in a
 * per-namespace map keyed by record id, with a secondary key-to-id index so the newest revision of a logical key
 * resolves in constant time. The matching and ordering logic in {@link matchesQuery} and {@link orderRecords} is
 * pure and exported, so an edge key-value backend or a Node file store can reuse the exact same semantics and stay
 * byte-for-byte consistent with the reference implementation.
 */

import { invariant } from "../errors";
import { isExpired } from "../record";
import type { MemoryId, MemoryQuery, MemoryRecord, MemoryStore, NamespaceId } from "../types";

/** Whether a record satisfies every present constraint of a query, evaluated at the given instant. */
export function matchesQuery(record: MemoryRecord, query: MemoryQuery, at: number): boolean {
  if (query.namespace !== undefined && record.namespace !== query.namespace) {
    return false;
  }
  if (query.author !== undefined && record.author !== query.author) {
    return false;
  }
  if (query.kind !== undefined && record.kind !== query.kind) {
    return false;
  }
  if (query.keyPrefix !== undefined && !record.key.startsWith(query.keyPrefix)) {
    return false;
  }
  if (query.since !== undefined && record.updatedAt < query.since) {
    return false;
  }
  if (query.until !== undefined && record.updatedAt > query.until) {
    return false;
  }
  if (query.tags !== undefined && query.tags.length > 0) {
    const present = new Set(record.tags);
    for (const tag of query.tags) {
      if (!present.has(tag)) {
        return false;
      }
    }
  }
  if (query.includeExpired !== true && isExpired(record, at)) {
    return false;
  }
  return true;
}

/**
 * Order records deterministically: newest update first, then by descending version, then by id ascending as a
 * total tiebreaker, so the same set always lists in the same order regardless of insertion sequence.
 */
export function orderRecords(records: readonly MemoryRecord[]): readonly MemoryRecord[] {
  return [...records].sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) {
      return b.updatedAt - a.updatedAt;
    }
    if (a.version !== b.version) {
      return b.version - a.version;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

interface NamespaceBucket {
  readonly byId: Map<MemoryId, MemoryRecord>;
  readonly keyToId: Map<string, MemoryId>;
}

/**
 * A pure in-memory {@link MemoryStore}. It carries no runtime dependency and is the canonical backend used by the
 * facade by default. A clock is injectable so expiry checks are deterministic in tests.
 */
export class InMemoryStore implements MemoryStore {
  private readonly namespaces = new Map<NamespaceId, NamespaceBucket>();
  private readonly now: () => number;

  constructor(options: { readonly now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  private bucket(namespace: NamespaceId): NamespaceBucket {
    let found = this.namespaces.get(namespace);
    if (found === undefined) {
      found = { byId: new Map(), keyToId: new Map() };
      this.namespaces.set(namespace, found);
    }
    return found;
  }

  put(record: MemoryRecord): Promise<void> {
    invariant(record.namespace.length > 0, "INVALID_NAMESPACE", "record namespace must be set", {
      id: record.id,
    });
    const bucket = this.bucket(record.namespace);
    bucket.byId.set(record.id, record);
    bucket.keyToId.set(record.key, record.id);
    return Promise.resolve();
  }

  get(namespace: NamespaceId, id: MemoryId): Promise<MemoryRecord | undefined> {
    return Promise.resolve(this.namespaces.get(namespace)?.byId.get(id));
  }

  getByKey(namespace: NamespaceId, key: string): Promise<MemoryRecord | undefined> {
    const bucket = this.namespaces.get(namespace);
    if (bucket === undefined) {
      return Promise.resolve(undefined);
    }
    const id = bucket.keyToId.get(key);
    return Promise.resolve(id === undefined ? undefined : bucket.byId.get(id));
  }

  delete(namespace: NamespaceId, id: MemoryId): Promise<boolean> {
    const bucket = this.namespaces.get(namespace);
    if (bucket === undefined) {
      return Promise.resolve(false);
    }
    const record = bucket.byId.get(id);
    if (record === undefined) {
      return Promise.resolve(false);
    }
    bucket.byId.delete(id);
    if (bucket.keyToId.get(record.key) === id) {
      bucket.keyToId.delete(record.key);
    }
    return Promise.resolve(true);
  }

  list(query: MemoryQuery = {}): Promise<readonly MemoryRecord[]> {
    const at = this.now();
    const collected: MemoryRecord[] = [];
    const scan = (bucket: NamespaceBucket): void => {
      for (const record of bucket.byId.values()) {
        if (matchesQuery(record, query, at)) {
          collected.push(record);
        }
      }
    };
    if (query.namespace !== undefined) {
      const bucket = this.namespaces.get(query.namespace);
      if (bucket !== undefined) {
        scan(bucket);
      }
    } else {
      for (const bucket of this.namespaces.values()) {
        scan(bucket);
      }
    }
    const ordered = orderRecords(collected);
    return Promise.resolve(query.limit === undefined ? ordered : ordered.slice(0, Math.max(0, query.limit)));
  }

  clear(namespace: NamespaceId): Promise<number> {
    const bucket = this.namespaces.get(namespace);
    if (bucket === undefined) {
      return Promise.resolve(0);
    }
    const count = bucket.byId.size;
    this.namespaces.delete(namespace);
    return Promise.resolve(count);
  }
}

/** Construct an {@link InMemoryStore}. A thin, named alternative to `new` for ergonomic call sites. */
export function inMemoryStore(options: { readonly now?: () => number } = {}): InMemoryStore {
  return new InMemoryStore(options);
}
