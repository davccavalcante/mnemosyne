/**
 * The edge barrel. It re-exports the node-free core and adds an adapter from an edge key-value namespace, the
 * Cloudflare Workers KV shape and its many lookalikes, to a {@link MemoryStore}. Nothing here imports `node:`, so
 * the whole surface runs on Cloudflare Workers, Vercel Edge, Deno Deploy, and the browser. This is how a pool of
 * agents shares persistent memory close to the user, with low latency, on infrastructure the developer controls.
 */

export * from "../adapter";
export * from "../audit";
export * from "../context";
export * from "../errors";
export * from "../identity";
export * from "../masking";
export * from "../mcp";
export * from "../mnemosyne";
export * from "../record";
export * from "../signing";
export * from "../store";
export * from "../types";

import { kvMemoryStore } from "../adapter";
import type { MemoryStore } from "../types";

/** A single key listed by an edge key-value namespace. */
export interface EdgeKvKey {
  readonly name: string;
}

/** The result of listing an edge key-value namespace by prefix. */
export interface EdgeKvList {
  readonly keys: readonly EdgeKvKey[];
}

/**
 * The minimal subset of the Cloudflare Workers KV API that Mnemosyne uses. Real KV namespaces, and most edge
 * key-value services, already satisfy this shape, so an existing binding plugs straight in.
 */
export interface EdgeKvNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: { readonly prefix: string }): Promise<EdgeKvList>;
}

/**
 * Adapt an edge key-value namespace into a {@link MemoryStore}. The clock is injectable so expiry is deterministic
 * in tests; in production it defaults to wall-clock time.
 */
export function edgeKvStore(
  namespace: EdgeKvNamespace,
  options: { readonly now?: () => number } = {},
): MemoryStore {
  return kvMemoryStore(
    {
      async get(key) {
        const value = await namespace.get(key);
        return value === null ? undefined : value;
      },
      put(key, value) {
        return namespace.put(key, value);
      },
      delete(key) {
        return namespace.delete(key);
      },
      async list(prefix) {
        const result = await namespace.list({ prefix });
        return result.keys.map((entry) => entry.name);
      },
    },
    options,
  );
}
