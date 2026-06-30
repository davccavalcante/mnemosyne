import { describe, expect, it } from "vitest";
import { canonicalize, utf8 } from "../src/canonical";

describe("canonicalize", () => {
  it("sorts object keys at every depth", () => {
    const a = canonicalize({ b: 1, a: { d: 4, c: 3 } });
    const b = canonicalize({ a: { c: 3, d: 4 }, b: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":{"c":3,"d":4},"b":1}');
  });

  it("drops undefined values so equal structures match", () => {
    expect(canonicalize({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it("preserves array order", () => {
    expect(canonicalize([3, 1, 2])).toBe("[3,1,2]");
  });

  it("serializes null as null", () => {
    expect(canonicalize(null)).toBe("null");
  });
});

describe("utf8", () => {
  it("encodes a string to bytes backed by an ArrayBuffer", () => {
    const bytes = utf8("mn");
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.buffer).toBeInstanceOf(ArrayBuffer);
    expect([...bytes]).toEqual([109, 110]);
  });

  it("round trips multibyte characters", () => {
    const bytes = utf8("é");
    expect(bytes.length).toBe(2);
  });
});
