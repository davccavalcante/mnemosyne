/**
 * Memory as a Model Context Protocol resource. This module turns a {@link Mnemosyne} instance into the small set
 * of tools and resources an MCP client or agent runtime can call: remember, recall, and query, plus a resource
 * descriptor that lists what a namespace holds. The shapes are intentionally plain objects, so they drop into any
 * MCP server registration without pulling an SDK dependency into the core.
 */

import { invariant } from "../errors";
import type { Mnemosyne } from "../mnemosyne";
import type { MemoryKind, MemoryRecord, MemoryValue } from "../types";

/** A minimal MCP-style tool: a name, a description, and an async handler over a plain argument object. */
export interface MemoryTool<Args, Result> {
  readonly name: string;
  readonly description: string;
  handler(args: Args): Promise<Result>;
}

/** Arguments accepted by the remember tool. */
export interface RememberArgs {
  readonly key: string;
  readonly value: MemoryValue;
  readonly kind?: MemoryKind;
  readonly tags?: readonly string[];
}

/** Arguments accepted by the recall tool. */
export interface RecallArgs {
  readonly key: string;
}

/** Arguments accepted by the query tool. */
export interface QueryArgs {
  readonly kind?: MemoryKind;
  readonly keyPrefix?: string;
  readonly limit?: number;
}

/** The compact view of a record returned to an MCP caller. */
export interface MemoryView {
  readonly id: string;
  readonly key: string;
  readonly kind: MemoryKind;
  readonly value: MemoryValue;
  readonly tags: readonly string[];
  readonly updatedAt: number;
  readonly version: number;
}

function toView(record: MemoryRecord): MemoryView {
  return {
    id: record.id,
    key: record.key,
    kind: record.kind,
    value: record.value,
    tags: record.tags,
    updatedAt: record.updatedAt,
    version: record.version,
  };
}

/** Build the `mnemosyne_remember` tool bound to an instance. */
export function createRememberTool(memory: Mnemosyne): MemoryTool<RememberArgs, MemoryView> {
  return {
    name: "mnemosyne_remember",
    description: "Store a memory under a key in the shared namespace, returning the stored record.",
    async handler(args) {
      invariant(typeof args.key === "string", "INVALID_KEY", "remember requires a string key");
      const record = await memory.remember({
        key: args.key,
        value: args.value,
        ...(args.kind !== undefined ? { kind: args.kind } : {}),
        ...(args.tags !== undefined ? { tags: args.tags } : {}),
      });
      return toView(record);
    },
  };
}

/** Build the `mnemosyne_recall` tool bound to an instance. */
export function createRecallTool(memory: Mnemosyne): MemoryTool<RecallArgs, MemoryView | null> {
  return {
    name: "mnemosyne_recall",
    description: "Recall the newest memory for a key in the shared namespace, or null when absent.",
    async handler(args) {
      invariant(typeof args.key === "string", "INVALID_KEY", "recall requires a string key");
      const record = await memory.recall(args.key);
      return record === undefined ? null : toView(record);
    },
  };
}

/** Build the `mnemosyne_query` tool bound to an instance. */
export function createQueryTool(memory: Mnemosyne): MemoryTool<QueryArgs, readonly MemoryView[]> {
  return {
    name: "mnemosyne_query",
    description: "List memories in the shared namespace, optionally filtered by kind or key prefix.",
    async handler(args) {
      const records = await memory.query({
        ...(args.kind !== undefined ? { kind: args.kind } : {}),
        ...(args.keyPrefix !== undefined ? { keyPrefix: args.keyPrefix } : {}),
        ...(args.limit !== undefined ? { limit: args.limit } : {}),
      });
      return records.map(toView);
    },
  };
}

/** An MCP resource descriptor for a memory namespace. */
export interface MemoryResource {
  readonly uri: string;
  readonly name: string;
  readonly description: string;
  read(): Promise<readonly MemoryView[]>;
}

/** Build a read-only MCP resource that lists the current contents of the bound namespace. */
export function createMemoryResource(memory: Mnemosyne): MemoryResource {
  const namespace = memory.scope;
  return {
    uri: `mnemosyne://${namespace}`,
    name: `memory:${namespace}`,
    description: `The shared memory of namespace ${namespace}.`,
    async read() {
      const records = await memory.query();
      return records.map(toView);
    },
  };
}

/** The full tool set for a Mnemosyne instance, ready to register on an MCP server. */
export function createMemoryTools(
  memory: Mnemosyne,
): readonly [
  MemoryTool<RememberArgs, MemoryView>,
  MemoryTool<RecallArgs, MemoryView | null>,
  MemoryTool<QueryArgs, readonly MemoryView[]>,
] {
  return [createRememberTool(memory), createRecallTool(memory), createQueryTool(memory)];
}
