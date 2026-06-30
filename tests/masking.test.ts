import { describe, expect, it } from "vitest";
import { MnemosyneError } from "../src/errors";
import { maskRecord, maskRecords, maskValue } from "../src/masking";
import { createRecord } from "../src/record";
import { asNamespaceId, type MaskingPolicy } from "../src/types";

const ns = asNamespaceId("ns");

describe("maskValue", () => {
  it("redacts a field matched by key", async () => {
    const policy: MaskingPolicy = { rules: [{ match: "key", pattern: "^secret$", strategy: "redact" }] };
    const masked = await maskValue({ secret: "abc", public: "ok" }, policy);
    expect(masked).toEqual({ secret: "[REDACTED]", public: "ok" });
  });

  it("hashes a field deterministically by value match", async () => {
    const policy: MaskingPolicy = { rules: [{ match: "value", pattern: "@", strategy: "hash" }] };
    const a = await maskValue({ email: "user@example.com" }, policy);
    const b = await maskValue({ email: "user@example.com" }, policy);
    expect(a).toEqual(b);
    expect((a as { email: string }).email.startsWith("sha256:")).toBe(true);
  });

  it("partially masks a value, keeping the edges", async () => {
    const policy: MaskingPolicy = { rules: [{ match: "key", pattern: "token", strategy: "partial" }] };
    const masked = await maskValue({ token: "abcdef" }, policy);
    expect((masked as { token: string }).token).toBe("a****f");
  });

  it("recurses into nested objects", async () => {
    const policy: MaskingPolicy = { rules: [{ match: "key", pattern: "ssn", strategy: "redact" }] };
    const masked = await maskValue({ user: { ssn: "123", name: "x" } }, policy);
    expect(masked).toEqual({ user: { ssn: "[REDACTED]", name: "x" } });
  });

  it("rejects an invalid regular expression", async () => {
    const policy: MaskingPolicy = { rules: [{ match: "key", pattern: "(", strategy: "redact" }] };
    await expect(maskValue({ a: 1 }, policy)).rejects.toThrowError(MnemosyneError);
  });
});

describe("maskRecord", () => {
  it("masks the value and metadata and stamps residency", async () => {
    const record = await createRecord({
      namespace: ns,
      input: { key: "k", value: { secret: "s", ok: "v" }, metadata: { secret: "m" } },
      now: 1,
      version: 1,
    });
    const policy: MaskingPolicy = {
      rules: [{ match: "key", pattern: "secret", strategy: "redact" }],
      residency: "eu",
    };
    const masked = await maskRecord(record, policy);
    expect(masked.value).toEqual({ secret: "[REDACTED]", ok: "v" });
    expect(masked.metadata).toEqual({ secret: "[REDACTED]" });
    expect(masked.residency).toBe("eu");
    expect(masked.id).toBe(record.id);
  });

  it("masks a batch of records", async () => {
    const record = await createRecord({
      namespace: ns,
      input: { key: "k", value: { secret: "s" } },
      now: 1,
      version: 1,
    });
    const policy: MaskingPolicy = { rules: [{ match: "key", pattern: "secret", strategy: "redact" }] };
    const masked = await maskRecords([record], policy);
    expect(masked.length).toBe(1);
    expect((masked[0]?.value as { secret: string }).secret).toBe("[REDACTED]");
  });
});
