/**
 * The tamper-evident audit chain for memory access. Every remember, recall, forget, snapshot, and restore can be
 * appended as an event, and each chain entry hashes its event together with the previous entry's hash, so any
 * later edit, reorder, or deletion breaks the linkage and {@link verifyChain} reports exactly where. The chain is
 * append-only and node-free: it uses Web Crypto SHA-256, runs anywhere, and never reaches the network.
 */

import { canonicalize } from "../canonical";
import { invariant } from "../errors";
import type {
  AgentId,
  AuditEntry,
  ChainVerification,
  MemoryEvent,
  MemoryEventType,
  MemoryId,
  NamespaceId,
} from "../types";
import { sha256Hex } from "../webcrypto";

/** The fixed hash that precedes the first entry, anchoring the chain. */
export const GENESIS_HASH = "mnemosyne-genesis";

/** The fields a caller supplies to record an access; the sequence and payload hash are derived. */
export interface EventInput {
  readonly type: MemoryEventType;
  readonly namespace: NamespaceId;
  readonly at: number;
  readonly agent?: AgentId;
  readonly key?: string;
  readonly memoryId?: MemoryId;
}

async function buildEvent(input: EventInput, sequence: number): Promise<MemoryEvent> {
  const payloadHash = await sha256Hex(
    canonicalize({
      type: input.type,
      namespace: input.namespace,
      agent: input.agent,
      key: input.key,
      memoryId: input.memoryId,
      at: input.at,
    }),
  );
  return {
    sequence,
    type: input.type,
    namespace: input.namespace,
    agent: input.agent,
    key: input.key,
    memoryId: input.memoryId,
    at: input.at,
    payloadHash,
  };
}

/** Hash an entry's event together with the previous hash, the linkage that makes the chain tamper-evident. */
export async function hashEntry(event: MemoryEvent, previousHash: string): Promise<string> {
  return sha256Hex(canonicalize({ event, previousHash }));
}

/**
 * An append-only, tamper-evident log of memory-access events. Construct one per namespace or one per deployment,
 * append events as they happen, and verify or export the chain for audit. The clock is injected through the event
 * `at` field, so the chain is fully deterministic under test.
 */
export class AuditChain {
  private readonly entries: AuditEntry[] = [];
  // Serializes appends so concurrent callers cannot read the same head, hash off it in parallel, and push two
  // entries that both claim the same previousHash, which would break the chain. Each append runs after the prior
  // one settles, so the link order is always correct regardless of caller concurrency.
  private tail: Promise<unknown> = Promise.resolve();

  /** The number of entries recorded so far. */
  get length(): number {
    return this.entries.length;
  }

  /** The hash of the most recent entry, or the genesis hash when the chain is empty. */
  get head(): string {
    const last = this.entries.at(-1);
    return last === undefined ? GENESIS_HASH : last.hash;
  }

  /** Append an access event, linking it to the current head, and return the new entry. */
  append(input: EventInput): Promise<AuditEntry> {
    const run = async (): Promise<AuditEntry> => {
      const event = await buildEvent(input, this.entries.length);
      const previousHash = this.head;
      const hash = await hashEntry(event, previousHash);
      const entry: AuditEntry = { event, previousHash, hash };
      this.entries.push(entry);
      return entry;
    };
    const next = this.tail.then(run, run);
    // Keep the chain alive even if one append rejects, so later appends still run in order.
    this.tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /** A defensive copy of the chain, oldest entry first. */
  toArray(): readonly AuditEntry[] {
    return this.entries.map((entry) => ({ ...entry }));
  }

  /** Rebuild a chain instance from previously exported entries, without re-hashing. */
  static from(entries: readonly AuditEntry[]): AuditChain {
    const chain = new AuditChain();
    for (const entry of entries) {
      chain.entries.push({ ...entry });
    }
    return chain;
  }
}

/**
 * Verify a chain end to end: the first entry must follow the genesis hash, each subsequent entry must follow its
 * predecessor's hash, and every entry's hash must recompute exactly. Returns the first break, when any.
 */
export async function verifyChain(entries: readonly AuditEntry[]): Promise<ChainVerification> {
  invariant(Array.isArray(entries), "INVALID_STATE", "entries must be an array");
  let previousHash = GENESIS_HASH;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] as AuditEntry;
    if (entry.previousHash !== previousHash) {
      return {
        valid: false,
        length: entries.length,
        brokenAt: index,
        reason: `entry ${index} previousHash does not match the prior entry`,
      };
    }
    if (entry.event.sequence !== index) {
      return {
        valid: false,
        length: entries.length,
        brokenAt: index,
        reason: `entry ${index} has sequence ${entry.event.sequence}`,
      };
    }
    const recomputed = await hashEntry(entry.event, entry.previousHash);
    if (recomputed !== entry.hash) {
      return {
        valid: false,
        length: entries.length,
        brokenAt: index,
        reason: `entry ${index} hash does not match its content`,
      };
    }
    previousHash = entry.hash;
  }
  return { valid: true, length: entries.length, brokenAt: undefined, reason: undefined };
}
