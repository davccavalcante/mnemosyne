import { describe, expect, it } from "vitest";
import { invariant, isMnemosyneError, MnemosyneError } from "../src/errors";

describe("MnemosyneError", () => {
  it("carries a code and optional details", () => {
    const error = new MnemosyneError("INVALID_KEY", "bad key", { key: "" });
    expect(error.code).toBe("INVALID_KEY");
    expect(error.details).toEqual({ key: "" });
    expect(error.name).toBe("MnemosyneError");
    expect(error).toBeInstanceOf(Error);
  });

  it("holds instanceof across the prototype chain", () => {
    const error = new MnemosyneError("NOT_FOUND", "missing");
    expect(error instanceof MnemosyneError).toBe(true);
  });
});

describe("invariant", () => {
  it("does not throw when the condition holds", () => {
    expect(() => invariant(true, "INVALID_STATE", "ok")).not.toThrow();
  });

  it("throws a coded error when the condition fails", () => {
    try {
      invariant(false, "INVALID_QUERY", "nope", { q: 1 });
      expect.unreachable("invariant should have thrown");
    } catch (error) {
      expect(isMnemosyneError(error)).toBe(true);
      expect((error as MnemosyneError).code).toBe("INVALID_QUERY");
    }
  });
});

describe("isMnemosyneError", () => {
  it("narrows only Mnemosyne errors", () => {
    expect(isMnemosyneError(new MnemosyneError("NUMERIC", "x"))).toBe(true);
    expect(isMnemosyneError(new Error("other"))).toBe(false);
    expect(isMnemosyneError("string")).toBe(false);
  });
});
