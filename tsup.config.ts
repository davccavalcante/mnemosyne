import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "mnemosyne/index": "src/mnemosyne/index.ts",
    "record/index": "src/record/index.ts",
    "store/index": "src/store/index.ts",
    "identity/index": "src/identity/index.ts",
    "context/index": "src/context/index.ts",
    "masking/index": "src/masking/index.ts",
    "audit/index": "src/audit/index.ts",
    "signing/index": "src/signing/index.ts",
    "mcp/index": "src/mcp/index.ts",
    "adapter/index": "src/adapter/index.ts",
    "node/index": "src/node/index.ts",
    "edge/index": "src/edge/index.ts",
    "cli/index": "src/cli/index.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: false,
  splitting: false,
  treeshake: true,
  minify: false,
  platform: "neutral",
  target: "es2023",
  outExtension({ format }) {
    return { js: format === "cjs" ? ".cjs" : ".js" };
  },
});
