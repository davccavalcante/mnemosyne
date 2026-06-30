/**
 * Integration adapters that connect Mnemosyne to the world without coupling the core to any runtime. The
 * key-value adapter turns any minimal async string store, a Cloudflare KV namespace, a Node file shim, a Redis
 * client, into a full {@link MemoryStore}, reusing the exact query and ordering semantics of the in-memory
 * reference so behavior is identical everywhere. The persona guard detects identity drift across model swaps, and
 * the conversation memory adapter records a chat transcript as episodic memory any agent can recall.
 */

import { invariant } from "../errors";
import { deriveIdentity, identityDistance } from "../identity";
import type { Mnemosyne } from "../mnemosyne";
import { matchesQuery, orderRecords } from "../store";
import type {
  AgentId,
  Identity,
  MemoryInput,
  MemoryQuery,
  MemoryRecord,
  MemoryStore,
  NamespaceId,
  PersonaDefinition,
} from "../types";

/** A minimal async key-value backend: the smallest surface a store needs to be adapted from. */
export interface KvBackend {
  /** Read the string stored at a key, or `undefined` when absent. */
  get(key: string): Promise<string | undefined>;
  /** Write a string at a key. */
  put(key: string, value: string): Promise<void>;
  /** Delete a key. */
  delete(key: string): Promise<void>;
  /** List the keys that start with a prefix. */
  list(prefix: string): Promise<readonly string[]>;
}

const RECORD_PREFIX = "mem::";
const INDEX_PREFIX = "idx::";

function recordKey(namespace: NamespaceId, id: string): string {
  return `${RECORD_PREFIX}${namespace}::${id}`;
}

function indexKey(namespace: NamespaceId, key: string): string {
  return `${INDEX_PREFIX}${namespace}::${key}`;
}

/**
 * Adapt a {@link KvBackend} into a {@link MemoryStore}. Records serialize to canonical JSON under namespaced keys,
 * with a secondary key-to-id index, and listing reuses the shared {@link matchesQuery} and {@link orderRecords},
 * so a key-value backend behaves exactly like the in-memory reference store.
 */
export function kvMemoryStore(kv: KvBackend, options: { readonly now?: () => number } = {}): MemoryStore {
  const now = options.now ?? (() => Date.now());

  async function readRecord(key: string): Promise<MemoryRecord | undefined> {
    const raw = await kv.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as MemoryRecord);
  }

  return {
    async put(record) {
      await kv.put(recordKey(record.namespace, record.id), JSON.stringify(record));
      await kv.put(indexKey(record.namespace, record.key), record.id);
    },
    async get(namespace, id) {
      return readRecord(recordKey(namespace, id));
    },
    async getByKey(namespace, key) {
      const id = await kv.get(indexKey(namespace, key));
      return id === undefined ? undefined : readRecord(recordKey(namespace, id));
    },
    async delete(namespace, id) {
      const existing = await readRecord(recordKey(namespace, id));
      if (existing === undefined) {
        return false;
      }
      await kv.delete(recordKey(namespace, id));
      const indexed = await kv.get(indexKey(namespace, existing.key));
      if (indexed === id) {
        await kv.delete(indexKey(namespace, existing.key));
      }
      return true;
    },
    async list(query: MemoryQuery = {}) {
      const at = now();
      const prefix = query.namespace === undefined ? RECORD_PREFIX : `${RECORD_PREFIX}${query.namespace}::`;
      const keys = await kv.list(prefix);
      const collected: MemoryRecord[] = [];
      for (const key of keys) {
        const record = await readRecord(key);
        if (record !== undefined && matchesQuery(record, query, at)) {
          collected.push(record);
        }
      }
      const ordered = orderRecords(collected);
      return query.limit === undefined ? ordered : ordered.slice(0, Math.max(0, query.limit));
    },
    async clear(namespace) {
      const keys = await kv.list(`${RECORD_PREFIX}${namespace}::`);
      let count = 0;
      for (const key of keys) {
        const record = await readRecord(key);
        if (record !== undefined) {
          await kv.delete(key);
          await kv.delete(indexKey(namespace, record.key));
          count += 1;
        }
      }
      return count;
    },
  };
}

/** The verdict of a persona-drift check across a model swap. */
export interface PersonaGuardResult {
  /** Whether the identity is unchanged within the tolerance. */
  readonly stable: boolean;
  /** The directional distance from the baseline, zero when the persona is unchanged. */
  readonly distance: number;
  /** The fingerprint of the current identity. */
  readonly fingerprint: string;
  /** The current identity, ready to persist as the new baseline. */
  readonly identity: Identity;
}

/**
 * Guard a non-human entity's identity across a model swap. Given a baseline identity and the current persona
 * definition, project the current identity and report whether it still matches. Because the projection never
 * depends on the model, a swap from one provider to another keeps the distance at zero unless the persona
 * definition itself changed. This compares persona fingerprints, so it detects a changed persona, not a model
 * behaving differently under an unchanged persona.
 */
export async function personaGuard(
  baseline: Identity,
  current: PersonaDefinition,
  tolerance = 0,
): Promise<PersonaGuardResult> {
  invariant(tolerance >= 0 && tolerance <= 2, "INVALID_IDENTITY", "tolerance must lie in [0, 2]", {
    tolerance,
  });
  const identity = await deriveIdentity(current);
  const distance = identityDistance(baseline, identity);
  return {
    stable: identity.fingerprint === baseline.fingerprint || distance <= tolerance,
    distance,
    fingerprint: identity.fingerprint,
    identity,
  };
}

/** A single chat message, the unit a conversation memory adapter records. */
export interface ChatMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly content: string;
}

/**
 * Record a chat transcript as episodic memory, one record per message keyed by a stable, ordered key. This is the
 * bridge that lets a Vercel AI SDK style message array, or any chat loop, share its history through Mnemosyne so a
 * later agent or a swapped model recalls the conversation. Returns the stored records in order.
 */
export async function rememberConversation(
  memory: Mnemosyne,
  sessionKey: string,
  messages: readonly ChatMessage[],
  author?: AgentId,
): Promise<readonly MemoryRecord[]> {
  invariant(typeof sessionKey === "string" && sessionKey.length > 0, "INVALID_KEY", "sessionKey is required");
  const stored: MemoryRecord[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index] as ChatMessage;
    const input: MemoryInput = {
      key: `${sessionKey}/${String(index).padStart(6, "0")}`,
      value: { role: message.role, content: message.content },
      kind: "episodic",
      tags: ["conversation", message.role],
      ...(author !== undefined ? { author } : {}),
    };
    stored.push(await memory.remember(input));
  }
  return stored;
}
