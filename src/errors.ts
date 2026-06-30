/**
 * Mnemosyne error model. A single error type carries a stable machine-readable code so callers can branch on
 * `error.code` instead of parsing message text, plus an optional structured `details` bag for diagnostics.
 */

export type MnemosyneErrorCode =
  | "INVALID_CONFIG"
  | "INVALID_RECORD"
  | "INVALID_KEY"
  | "INVALID_NAMESPACE"
  | "INVALID_QUERY"
  | "INVALID_IDENTITY"
  | "INVALID_PERSONA"
  | "INVALID_CONTEXT"
  | "INVALID_MASK"
  | "INVALID_SNAPSHOT"
  | "INVALID_SIGNATURE"
  | "INVALID_STATE"
  | "NOT_FOUND"
  | "NUMERIC";

/** The single error class raised across the package. */
export class MnemosyneError extends Error {
  readonly code: MnemosyneErrorCode;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(code: MnemosyneErrorCode, message: string, details?: Readonly<Record<string, unknown>>) {
    super(message);
    this.name = "MnemosyneError";
    this.code = code;
    this.details = details;
    // Preserve the prototype chain across transpilation targets so `instanceof` holds.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Throw a {@link MnemosyneError} with the given code when `condition` is falsy. */
export function invariant(
  condition: unknown,
  code: MnemosyneErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): asserts condition {
  if (!condition) {
    throw new MnemosyneError(code, message, details);
  }
}

/** Narrow an unknown thrown value to a {@link MnemosyneError}. */
export function isMnemosyneError(value: unknown): value is MnemosyneError {
  return value instanceof MnemosyneError;
}
