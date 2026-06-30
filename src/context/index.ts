/**
 * The shared context: a namespace-scoped view of memory that any agent in a pool reads from and writes to. This
 * is the hippocampus of the swarm, the place a handoff between agents does not lose state and a long session does
 * not forget. It sits on top of any {@link MemoryStore}, so the shared context is portable across runtimes, and
 * it offers a budgeted window so a caller can pull only as much recent memory as a model's context allows.
 */

import { invariant } from "../errors";
import type { AgentId, MemoryKind, MemoryQuery, MemoryRecord, MemoryStore, NamespaceId } from "../types";

/** Options for assembling a budgeted context window. */
export interface WindowOptions {
  /** Maximum number of characters of canonical value to include. The newest memories are kept first. */
  readonly maxChars?: number;
  /** Maximum number of records to include. */
  readonly maxRecords?: number;
  /** Restrict to a single kind. */
  readonly kind?: MemoryKind;
}

/** A budgeted slice of recent memory, with the records that fit and how much budget they consumed. */
export interface ContextWindow {
  /** The records that fit the budget, newest first. */
  readonly records: readonly MemoryRecord[];
  /** Total characters of canonical value across the included records. */
  readonly chars: number;
  /** Whether records were left out because a budget was reached. */
  readonly truncated: boolean;
}

/** A handoff bundle: the shared memory one agent passes to another when it relinquishes a task. */
export interface Handoff {
  /** The namespace the work happens in. */
  readonly namespace: NamespaceId;
  /** The agent passing the baton. */
  readonly from: AgentId;
  /** The agent receiving the baton. */
  readonly to: AgentId;
  /** The shared records carried across the handoff, newest first. */
  readonly records: readonly MemoryRecord[];
  /** Epoch milliseconds the handoff was assembled. */
  readonly at: number;
}

/** A namespace-scoped, agent-shared view over a {@link MemoryStore}. */
export class SharedContext {
  constructor(
    private readonly store: MemoryStore,
    private readonly namespace: NamespaceId,
  ) {
    invariant(namespace.length > 0, "INVALID_NAMESPACE", "namespace must be a non-empty string");
  }

  /** The namespace this context is scoped to. */
  get scope(): NamespaceId {
    return this.namespace;
  }

  /** The most recently updated records in the namespace, newest first. */
  async recent(limit = 20): Promise<readonly MemoryRecord[]> {
    invariant(
      Number.isInteger(limit) && limit >= 0,
      "INVALID_QUERY",
      "limit must be a non-negative integer",
      {
        limit,
      },
    );
    return this.store.list({ namespace: this.namespace, limit });
  }

  /** Records of a single kind in the namespace, newest first. */
  async ofKind(kind: MemoryKind, limit?: number): Promise<readonly MemoryRecord[]> {
    const query: MemoryQuery =
      limit === undefined ? { namespace: this.namespace, kind } : { namespace: this.namespace, kind, limit };
    return this.store.list(query);
  }

  /**
   * Assemble a budgeted context window: pull recent records and include them newest first until a character or
   * record budget is reached. This lets a caller fit shared memory into a model's context window deterministically.
   */
  async window(options: WindowOptions = {}): Promise<ContextWindow> {
    const maxChars = options.maxChars ?? Number.POSITIVE_INFINITY;
    const maxRecords = options.maxRecords ?? Number.POSITIVE_INFINITY;
    invariant(maxChars >= 0, "INVALID_QUERY", "maxChars must be non-negative", { maxChars });
    invariant(maxRecords >= 0, "INVALID_QUERY", "maxRecords must be non-negative", { maxRecords });

    const candidates =
      options.kind === undefined
        ? await this.store.list({ namespace: this.namespace })
        : await this.store.list({ namespace: this.namespace, kind: options.kind });

    const included: MemoryRecord[] = [];
    let chars = 0;
    let truncated = false;
    for (const record of candidates) {
      if (included.length >= maxRecords) {
        truncated = true;
        break;
      }
      const cost = JSON.stringify(record.value).length;
      if (chars + cost > maxChars && included.length > 0) {
        truncated = true;
        break;
      }
      included.push(record);
      chars += cost;
    }
    return { records: included, chars, truncated };
  }

  /** The distinct agents that have authored memory in this namespace, sorted. */
  async contributors(): Promise<readonly AgentId[]> {
    const records = await this.store.list({ namespace: this.namespace });
    const authors = new Set<AgentId>();
    for (const record of records) {
      authors.add(record.author);
    }
    return [...authors].sort();
  }

  /**
   * Assemble a handoff bundle from one agent to another: the recent shared records that the receiving agent needs
   * to continue without re-deriving state. This is the typed baton that prevents the telephone-game degradation of
   * passing context as free text.
   */
  async handoff(from: AgentId, to: AgentId, at: number, limit = 50): Promise<Handoff> {
    invariant(from.length > 0 && to.length > 0, "INVALID_CONTEXT", "both agents must be identified");
    const records = await this.recent(limit);
    return { namespace: this.namespace, from, to, records, at };
  }
}

/** Construct a {@link SharedContext} for a namespace over a store. */
export function sharedContext(store: MemoryStore, namespace: NamespaceId): SharedContext {
  return new SharedContext(store, namespace);
}
