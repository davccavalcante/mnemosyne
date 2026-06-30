import { describe, expect, it } from "vitest";
import {
  createMemoryResource,
  createMemoryTools,
  createQueryTool,
  createRecallTool,
  createRememberTool,
} from "../src/mcp";
import { Mnemosyne } from "../src/mnemosyne";
import { asNamespaceId } from "../src/types";

describe("MCP tools", () => {
  it("remembers through the remember tool", async () => {
    const memory = new Mnemosyne();
    const tool = createRememberTool(memory);
    expect(tool.name).toBe("mnemosyne_remember");
    const view = await tool.handler({ key: "k", value: "v", kind: "fact", tags: ["t"] });
    expect(view.key).toBe("k");
    expect(view.value).toBe("v");
    expect(view.tags).toEqual(["t"]);
  });

  it("recalls through the recall tool and returns null when absent", async () => {
    const memory = new Mnemosyne();
    const recall = createRecallTool(memory);
    expect(tool_name(recall)).toBe("mnemosyne_recall");
    expect(await recall.handler({ key: "missing" })).toBeNull();
    await memory.set("k", "v");
    expect((await recall.handler({ key: "k" }))?.value).toBe("v");
  });

  it("queries through the query tool", async () => {
    const memory = new Mnemosyne();
    await memory.remember({ key: "user/1", value: 1 });
    await memory.remember({ key: "user/2", value: 2 });
    const query = createQueryTool(memory);
    const all = await query.handler({});
    expect(all.length).toBe(2);
    const prefixed = await query.handler({ keyPrefix: "user/", limit: 1 });
    expect(prefixed.length).toBe(1);
  });

  it("rejects a non-string key", async () => {
    const memory = new Mnemosyne();
    const tool = createRememberTool(memory);
    // biome-ignore lint/suspicious/noExplicitAny: testing runtime validation
    await expect(tool.handler({ key: 1 as any, value: "v" })).rejects.toThrowError();
  });

  it("exposes a readable resource for the namespace", async () => {
    const memory = new Mnemosyne({ namespace: asNamespaceId("team") });
    await memory.set("k", "v");
    const resource = createMemoryResource(memory);
    expect(resource.uri).toBe("mnemosyne://team");
    expect((await resource.read()).length).toBe(1);
  });

  it("bundles the full tool set", () => {
    const memory = new Mnemosyne();
    const tools = createMemoryTools(memory);
    expect(tools.map((t) => t.name)).toEqual(["mnemosyne_remember", "mnemosyne_recall", "mnemosyne_query"]);
  });
});

function tool_name(tool: { readonly name: string }): string {
  return tool.name;
}
