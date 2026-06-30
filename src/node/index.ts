/**
 * The Node barrel. It re-exports the node-free core and adds a file-backed {@link MemoryStore}, the only surface
 * in the package that touches `node:fs`. The file store persists the namespace as a single JSON object on disk, so
 * memory survives a process restart and a deployment, stays inspectable with ordinary tools, and needs no
 * database. It is the local-first, sovereign default: memory on the developer's own disk.
 *
 * Concurrency. Every write re-reads the current file inside a per-path serialized critical section and then
 * replaces the file atomically (temp file plus rename), so a pool of agents sharing one file IN THE SAME PROCESS
 * never loses a write and a reader never sees a torn file. Separate operating-system processes writing the same
 * file are NOT serialized by this store and can still race; for a concurrent multi-process pool, back
 * {@link kvMemoryStore} with a real database that provides transactions or locking.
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

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { type KvBackend, kvMemoryStore } from "../adapter";
import type { MemoryStore } from "../types";

// Per-path write chains so every FileKvBackend on the same file serializes its read-modify-write, which keeps a
// pool of agents sharing one file in one process safe from lost writes. Keyed by the file path.
const writeChains = new Map<string, Promise<void>>();

/**
 * A file-backed key-value backend. Each operation reads the current file fresh rather than trusting a long-lived
 * cache, writes are serialized per path and committed atomically through a temp file and rename, so concurrent
 * writers in the same process cannot clobber each other. For multi-process access or high write volume, plug a
 * real database in through {@link kvMemoryStore} instead.
 */
class FileKvBackend implements KvBackend {
  constructor(private readonly path: string) {}

  private async readMap(): Promise<Map<string, string>> {
    try {
      const text = await readFile(this.path, "utf8");
      return new Map(Object.entries(JSON.parse(text) as Record<string, string>));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
      return new Map();
    }
  }

  private async writeMap(map: Map<string, string>): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const record: Record<string, string> = {};
    for (const [key, value] of map) {
      record[key] = value;
    }
    // Write to a per-process temp file then atomically rename onto the target, so a reader never observes a
    // partial file and a crash mid-write cannot corrupt the store.
    const tempPath = `${this.path}.${process.pid}.tmp`;
    await writeFile(tempPath, JSON.stringify(record), "utf8");
    await rename(tempPath, this.path);
  }

  /**
   * Run a read-modify-write atomically with respect to every other write to the same path in this process,
   * re-reading the latest on-disk state inside the critical section so a write never clobbers another writer's
   * keys from a stale snapshot.
   */
  private mutate(change: (map: Map<string, string>) => boolean): Promise<void> {
    const previous = writeChains.get(this.path) ?? Promise.resolve();
    const next = previous.then(async () => {
      const map = await this.readMap();
      if (change(map)) {
        await this.writeMap(map);
      }
    });
    // Keep the chain alive even if one write rejects, so later writes to the same path still run.
    writeChains.set(
      this.path,
      next.catch(() => undefined),
    );
    return next;
  }

  async get(key: string): Promise<string | undefined> {
    return (await this.readMap()).get(key);
  }

  put(key: string, value: string): Promise<void> {
    return this.mutate((map) => {
      map.set(key, value);
      return true;
    });
  }

  delete(key: string): Promise<void> {
    return this.mutate((map) => map.delete(key));
  }

  async list(prefix: string): Promise<readonly string[]> {
    const keys: string[] = [];
    for (const key of (await this.readMap()).keys()) {
      if (key.startsWith(prefix)) {
        keys.push(key);
      }
    }
    return keys;
  }
}

/**
 * A {@link MemoryStore} backed by a single JSON file on disk. Memory persists across restarts. Writes are
 * serialized per path and committed atomically, so agents sharing one file in the same process do not lose
 * writes; a concurrent multi-process pool still needs a real database through {@link kvMemoryStore}. The clock is
 * injectable so expiry is deterministic in tests.
 */
export function fileMemoryStore(path: string, options: { readonly now?: () => number } = {}): MemoryStore {
  return kvMemoryStore(new FileKvBackend(path), options);
}
