/**
 * Memory record construction and validation. A record is content-addressed: its `contentHash` is the SHA-256 of
 * the canonical value, so the same value always yields the same hash regardless of how it was built. Tags are
 * sorted and de-duplicated so two records with the same logical tags compare equal, and identifiers are derived
 * deterministically from the namespace, key, and version so a write is reproducible under an injected clock.
 */

import { canonicalize } from "../canonical";
import { invariant } from "../errors";
import {
  type AgentId,
  asMemoryId,
  MEMORY_KINDS,
  type MemoryId,
  type MemoryInput,
  type MemoryKind,
  type MemoryRecord,
  type MemoryValue,
  type NamespaceId,
} from "../types";
import { sha256Hex } from "../webcrypto";

const DEFAULT_AUTHOR = "anonymous";
const DEFAULT_KIND: MemoryKind = "fact";

/** Validate and normalize a key: a non-empty string with no leading or trailing whitespace. */
export function normalizeKey(key: string): string {
  invariant(
    typeof key === "string" && key.trim().length > 0,
    "INVALID_KEY",
    "key must be a non-empty string",
    {
      key,
    },
  );
  return key.trim();
}

/** Validate a namespace identifier: a non-empty string. */
export function assertNamespace(namespace: string): void {
  invariant(
    typeof namespace === "string" && namespace.trim().length > 0,
    "INVALID_NAMESPACE",
    "namespace must be a non-empty string",
    { namespace },
  );
}

/** Sort and de-duplicate tags so equal tag sets are byte-equal after canonicalization. */
export function normalizeTags(tags: readonly string[] | undefined): readonly string[] {
  if (tags === undefined) {
    return [];
  }
  const seen = new Set<string>();
  for (const tag of tags) {
    invariant(typeof tag === "string", "INVALID_RECORD", "every tag must be a string", { tag });
    const trimmed = tag.trim();
    if (trimmed.length > 0) {
      seen.add(trimmed);
    }
  }
  return [...seen].sort();
}

/** Whether a value is one of the recognized memory kinds. */
export function isMemoryKind(value: unknown): value is MemoryKind {
  return typeof value === "string" && (MEMORY_KINDS as readonly string[]).includes(value);
}

/** The content address of a value: lowercase hex SHA-256 of its canonical JSON. */
export function contentHashOf(value: MemoryValue): Promise<string> {
  return sha256Hex(canonicalize(value));
}

/**
 * Derive a deterministic record id from the namespace, key, and version. The id is `mem_` plus a short hash, so
 * the same logical write always produces the same id without a random source, which keeps snapshots reproducible.
 */
export async function deriveMemoryId(
  namespace: NamespaceId,
  key: string,
  version: number,
): Promise<MemoryId> {
  const digest = await sha256Hex(canonicalize({ namespace, key, version }));
  return asMemoryId(`mem_${digest.slice(0, 24)}`);
}

/** Options governing how {@link createRecord} fills derived fields. */
export interface CreateRecordOptions {
  readonly namespace: NamespaceId;
  readonly input: MemoryInput;
  readonly now: number;
  /** The version of this write, starting at 1. */
  readonly version: number;
  /** The createdAt of the first revision, when this is an update rather than an insert. */
  readonly createdAt?: number;
}

/**
 * Build a fully-formed {@link MemoryRecord} from caller input and derived metadata. The value is validated to be
 * JSON-serializable through canonicalization, the content hash is computed, and the ttl is resolved to an
 * absolute `expiresAt`.
 */
export async function createRecord(options: CreateRecordOptions): Promise<MemoryRecord> {
  const { namespace, input, now, version } = options;
  assertNamespace(namespace);
  const key = normalizeKey(input.key);
  invariant(
    version >= 1 && Number.isInteger(version),
    "INVALID_RECORD",
    "version must be a positive integer",
    {
      version,
    },
  );
  invariant(input.value !== undefined, "INVALID_RECORD", "value must not be undefined", { key });

  const kind = input.kind ?? DEFAULT_KIND;
  invariant(isMemoryKind(kind), "INVALID_RECORD", "kind must be a recognized memory kind", { kind });

  if (input.ttlMs !== undefined) {
    invariant(
      Number.isFinite(input.ttlMs) && input.ttlMs > 0,
      "INVALID_RECORD",
      "ttlMs must be a positive number",
      { ttlMs: input.ttlMs },
    );
  }

  const author = (input.author ?? (DEFAULT_AUTHOR as AgentId)) as AgentId;
  const tags = normalizeTags(input.tags);
  const metadata = input.metadata ?? {};
  const contentHash = await contentHashOf(input.value);
  const id = await deriveMemoryId(namespace, key, version);

  return {
    id,
    namespace,
    author,
    kind,
    key,
    value: input.value,
    tags,
    metadata,
    createdAt: options.createdAt ?? now,
    updatedAt: now,
    version,
    expiresAt: input.ttlMs === undefined ? undefined : now + input.ttlMs,
    residency: input.residency,
    contentHash,
  };
}

/** Whether a record is expired relative to an instant. Records without a ttl never expire. */
export function isExpired(record: MemoryRecord, at: number): boolean {
  return record.expiresAt !== undefined && record.expiresAt <= at;
}
