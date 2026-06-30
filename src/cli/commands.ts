/**
 * The Mnemosyne command-line surface. Each command is a small async function over parsed arguments and an output
 * sink, returning a process exit code, so the whole CLI is testable without spawning a process. Exit codes are
 * stable and documented: 0 success, 2 usage error, 10 not found, 20 invalid input, 21 verification failed. The CLI
 * persists to a Node file store by default, so memory written in one invocation is recalled by the next.
 */

import { readFile, writeFile } from "node:fs/promises";
import { verifyChain } from "../audit";
import { isMnemosyneError } from "../errors";
import { deriveIdentity } from "../identity";
import { createMnemosyne } from "../mnemosyne";
import { fileMemoryStore } from "../node";
import { generateSigningKeyPair } from "../signing";
import {
  type AgentId,
  type AuditEntry,
  asEntityId,
  asNamespaceId,
  type MemoryKind,
  type MemorySnapshot,
  type MemoryValue,
  type PersonaDefinition,
} from "../types";

/** The package version, kept in sync with package.json by the release gate. */
export const VERSION = "1.0.0";

const DEFAULT_STORE = "mnemosyne-store/memory.json";
const DEFAULT_NAMESPACE = "default";

/** Exit codes the CLI returns, stable across releases. */
export const EXIT = {
  OK: 0,
  USAGE: 2,
  NOT_FOUND: 10,
  INVALID: 20,
  VERIFY_FAILED: 21,
} as const;

/** A sink for CLI output, so tests can capture lines instead of writing to the terminal. */
export interface Io {
  out(line: string): void;
  err(line: string): void;
}

interface Parsed {
  readonly command: string | undefined;
  readonly positionals: readonly string[];
  readonly flags: Readonly<Record<string, string | boolean>>;
}

/** Parse argv into a command, positionals, and `--flag value` or `--flag` boolean flags. */
export function parseArgs(argv: readonly string[]): Parsed {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  let command: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] as string;
    if (token.startsWith("--")) {
      const name = token.slice(2);
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[name] = next;
        index += 1;
      } else {
        flags[name] = true;
      }
    } else if (command === undefined) {
      command = token;
    } else {
      positionals.push(token);
    }
  }
  return { command, positionals, flags };
}

function flagString(flags: Parsed["flags"], name: string): string | undefined {
  const value = flags[name];
  return typeof value === "string" ? value : undefined;
}

function storePath(flags: Parsed["flags"]): string {
  return flagString(flags, "store") ?? process.env["MNEMOSYNE_STORE"] ?? DEFAULT_STORE;
}

function namespaceOf(flags: Parsed["flags"]): string {
  return flagString(flags, "namespace") ?? DEFAULT_NAMESPACE;
}

function buildMemory(flags: Parsed["flags"]) {
  const store = fileMemoryStore(storePath(flags));
  return createMnemosyne({ store, namespace: asNamespaceId(namespaceOf(flags)) });
}

function parseValue(raw: string): MemoryValue {
  try {
    return JSON.parse(raw) as MemoryValue;
  } catch {
    return raw;
  }
}

const HELP = `mnemosyne, persistent shared memory for Massive Intelligence (IM) agents

Usage:
  mnemosyne <command> [options]

Commands:
  remember <key> <value>   Store a memory. Value is parsed as JSON, or kept as a string.
  recall <key>             Print the value stored for a key. Exit 10 when absent.
  forget <key>             Delete the memory for a key. Exit 10 when absent.
  query                    List memories in the namespace.
  identity <entity> <json> Derive the deterministic 256-dimensional identity for a persona.
  snapshot                 Print a portable snapshot of the namespace.
  restore <file>           Import a snapshot file into the namespace.
  keygen                   Generate an Ed25519 signing key pair as JWKs.
  audit-verify <file>      Verify a tamper-evident audit chain file. Exit 21 when broken.

Options:
  --namespace <name>       Namespace to operate on (default: default).
  --store <path>           File store path (default: mnemosyne-store/memory.json).
  --kind <kind>            Memory kind for remember (fact, episodic, semantic, skill, persona, scratch).
  --tags <a,b,c>           Comma-separated tags for remember.
  --author <agent>         Author agent id for remember.
  --limit <n>              Max records for query.
  --prefix <p>             Key prefix filter for query.
  --out <path>             Write output to a file instead of stdout (snapshot, keygen).
  --help, -h               Show this help.
  --version, -v            Show the version.

Exit codes: 0 ok, 2 usage, 10 not found, 20 invalid input, 21 verification failed.`;

async function cmdRemember(parsed: Parsed, io: Io): Promise<number> {
  const [key, value] = parsed.positionals;
  if (key === undefined || value === undefined) {
    io.err("usage: mnemosyne remember <key> <value>");
    return EXIT.USAGE;
  }
  const memory = buildMemory(parsed.flags);
  const tags = flagString(parsed.flags, "tags");
  const kind = flagString(parsed.flags, "kind");
  const author = flagString(parsed.flags, "author");
  const record = await memory.remember({
    key,
    value: parseValue(value),
    ...(kind !== undefined ? { kind: kind as MemoryKind } : {}),
    ...(tags !== undefined ? { tags: tags.split(",").map((tag) => tag.trim()) } : {}),
    ...(author !== undefined ? { author: author as AgentId } : {}),
  });
  io.out(`${record.id} (version ${record.version})`);
  return EXIT.OK;
}

async function cmdRecall(parsed: Parsed, io: Io): Promise<number> {
  const [key] = parsed.positionals;
  if (key === undefined) {
    io.err("usage: mnemosyne recall <key>");
    return EXIT.USAGE;
  }
  const memory = buildMemory(parsed.flags);
  const record = await memory.recall(key);
  if (record === undefined) {
    io.err(`not found: ${key}`);
    return EXIT.NOT_FOUND;
  }
  io.out(JSON.stringify(record.value));
  return EXIT.OK;
}

async function cmdForget(parsed: Parsed, io: Io): Promise<number> {
  const [key] = parsed.positionals;
  if (key === undefined) {
    io.err("usage: mnemosyne forget <key>");
    return EXIT.USAGE;
  }
  const memory = buildMemory(parsed.flags);
  const removed = await memory.forget(key);
  if (!removed) {
    io.err(`not found: ${key}`);
    return EXIT.NOT_FOUND;
  }
  io.out(`forgot ${key}`);
  return EXIT.OK;
}

async function cmdQuery(parsed: Parsed, io: Io): Promise<number> {
  const memory = buildMemory(parsed.flags);
  const kind = flagString(parsed.flags, "kind");
  const prefix = flagString(parsed.flags, "prefix");
  const limit = flagString(parsed.flags, "limit");
  const records = await memory.query({
    ...(kind !== undefined ? { kind: kind as MemoryKind } : {}),
    ...(prefix !== undefined ? { keyPrefix: prefix } : {}),
    ...(limit !== undefined ? { limit: Number.parseInt(limit, 10) } : {}),
  });
  for (const record of records) {
    io.out(`${record.key}\t${record.kind}\t${JSON.stringify(record.value)}`);
  }
  io.out(`${records.length} record(s)`);
  return EXIT.OK;
}

async function cmdIdentity(parsed: Parsed, io: Io): Promise<number> {
  const [entity, traitsJson] = parsed.positionals;
  if (entity === undefined || traitsJson === undefined) {
    io.err("usage: mnemosyne identity <entity> <traits-json>");
    return EXIT.USAGE;
  }
  const traits = JSON.parse(traitsJson) as PersonaDefinition["traits"];
  const versionFlag = flagString(parsed.flags, "version");
  const persona: PersonaDefinition =
    versionFlag === undefined
      ? { entity: asEntityId(entity), traits }
      : { entity: asEntityId(entity), traits, version: Number.parseInt(versionFlag, 10) };
  const identity = await deriveIdentity(persona);
  io.out(`entity: ${identity.entity}`);
  io.out(`dimensions: ${identity.dimensions}`);
  io.out(`fingerprint: ${identity.fingerprint}`);
  return EXIT.OK;
}

async function cmdSnapshot(parsed: Parsed, io: Io): Promise<number> {
  const memory = buildMemory(parsed.flags);
  const snapshot = await memory.snapshot();
  const json = JSON.stringify(snapshot, null, 2);
  const out = flagString(parsed.flags, "out");
  if (out !== undefined) {
    await writeFile(out, json, "utf8");
    io.out(`wrote ${snapshot.records.length} record(s) to ${out}`);
  } else {
    io.out(json);
  }
  return EXIT.OK;
}

async function cmdRestore(parsed: Parsed, io: Io): Promise<number> {
  const [file] = parsed.positionals;
  if (file === undefined) {
    io.err("usage: mnemosyne restore <file>");
    return EXIT.USAGE;
  }
  const snapshot = JSON.parse(await readFile(file, "utf8")) as MemorySnapshot;
  const memory = buildMemory(parsed.flags);
  const count = await memory.restore(snapshot);
  io.out(`restored ${count} record(s)`);
  return EXIT.OK;
}

async function cmdKeygen(parsed: Parsed, io: Io): Promise<number> {
  const keyPair = await generateSigningKeyPair();
  const json = JSON.stringify(keyPair, null, 2);
  const out = flagString(parsed.flags, "out");
  if (out !== undefined) {
    await writeFile(out, json, "utf8");
    io.out(`wrote key pair to ${out}`);
  } else {
    io.out(json);
  }
  return EXIT.OK;
}

async function cmdAuditVerify(parsed: Parsed, io: Io): Promise<number> {
  const [file] = parsed.positionals;
  if (file === undefined) {
    io.err("usage: mnemosyne audit-verify <file>");
    return EXIT.USAGE;
  }
  const entries = JSON.parse(await readFile(file, "utf8")) as readonly AuditEntry[];
  const result = await verifyChain(entries);
  if (result.valid) {
    io.out(`valid: ${result.length} entries`);
    return EXIT.OK;
  }
  io.err(`invalid at entry ${result.brokenAt}: ${result.reason}`);
  return EXIT.VERIFY_FAILED;
}

/** Run the CLI against an argv slice and an output sink, returning the process exit code. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  const parsed = parseArgs(argv);
  if (parsed.flags["version"] === true || parsed.flags["v"] === true) {
    io.out(VERSION);
    return EXIT.OK;
  }
  if (parsed.flags["help"] === true || parsed.flags["h"] === true) {
    io.out(HELP);
    return EXIT.OK;
  }
  if (parsed.command === undefined) {
    io.out(HELP);
    return EXIT.USAGE;
  }
  try {
    switch (parsed.command) {
      case "remember":
        return await cmdRemember(parsed, io);
      case "recall":
        return await cmdRecall(parsed, io);
      case "forget":
        return await cmdForget(parsed, io);
      case "query":
        return await cmdQuery(parsed, io);
      case "identity":
        return await cmdIdentity(parsed, io);
      case "snapshot":
        return await cmdSnapshot(parsed, io);
      case "restore":
        return await cmdRestore(parsed, io);
      case "keygen":
        return await cmdKeygen(parsed, io);
      case "audit-verify":
        return await cmdAuditVerify(parsed, io);
      default:
        io.err(`unknown command: ${parsed.command}`);
        io.err("run mnemosyne --help for usage");
        return EXIT.USAGE;
    }
  } catch (error) {
    if (isMnemosyneError(error)) {
      io.err(`${error.code}: ${error.message}`);
      return EXIT.INVALID;
    }
    io.err(error instanceof Error ? error.message : String(error));
    return EXIT.INVALID;
  }
}
