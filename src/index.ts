/**
 * The Mnemosyne root barrel: the node-free public surface. It re-exports the facade, the record and store model,
 * the deterministic identity projection, the shared context, masking, the tamper-evident audit chain, Ed25519
 * signing, the MCP tools, and the integration adapters. The Node file store lives behind `@takk/mnemosyne/node`
 * and the edge key-value adapter behind `@takk/mnemosyne/edge`, so importing the root never pulls a runtime in.
 */

export * from "./adapter";
export * from "./audit";
export * from "./context";
export * from "./errors";
export * from "./identity";
export * from "./masking";
export * from "./mcp";
export * from "./mnemosyne";
export * from "./record";
export * from "./signing";
export * from "./store";
export * from "./types";
