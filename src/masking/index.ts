/**
 * Field-level masking and data residency. Before a record leaves a trust boundary, a {@link MaskingPolicy}
 * redacts, hashes, or partially masks fields whose key or value matches a rule, and optionally stamps a residency
 * tag. Masking is deterministic: the `hash` strategy uses SHA-256, so the same sensitive value always maps to the
 * same digest, which keeps masked records joinable without revealing the plaintext. The original record is never
 * mutated; a new masked record is returned.
 */

import { invariant, MnemosyneError } from "../errors";
import type { MaskingPolicy, MaskRule, MaskStrategy, MemoryRecord, MemoryValue } from "../types";
import { sha256Hex } from "../webcrypto";

const REDACTED = "[REDACTED]";

function compileRule(rule: MaskRule): RegExp {
  invariant(
    rule.match === "key" || rule.match === "value",
    "INVALID_MASK",
    "rule.match must be 'key' or 'value'",
    { match: rule.match },
  );
  try {
    return new RegExp(rule.pattern);
  } catch (_error) {
    throw new MnemosyneError("INVALID_MASK", "rule.pattern is not a valid regular expression", {
      pattern: rule.pattern,
    });
  }
}

async function applyStrategy(strategy: MaskStrategy, value: MemoryValue): Promise<MemoryValue> {
  if (strategy === "redact") {
    return REDACTED;
  }
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (strategy === "hash") {
    return `sha256:${await sha256Hex(text)}`;
  }
  // partial: keep the first and last character, mask the middle, never shrinking below a fixed mask width.
  if (text.length <= 2) {
    return "**";
  }
  const first = text.slice(0, 1);
  const last = text.slice(-1);
  return `${first}${"*".repeat(Math.max(2, text.length - 2))}${last}`;
}

async function maskField(
  key: string,
  value: MemoryValue,
  rules: readonly { readonly rule: MaskRule; readonly regex: RegExp }[],
): Promise<MemoryValue> {
  // A key rule can mask a whole field, including a nested object or array, by its name.
  for (const { rule, regex } of rules) {
    if (rule.match === "key" && key.length > 0 && regex.test(key)) {
      return applyStrategy(rule.strategy, value);
    }
  }
  // Recurse into containers so value rules only ever match scalar leaves, never a stringified container.
  if (Array.isArray(value)) {
    const masked: MemoryValue[] = [];
    for (const element of value) {
      masked.push(await maskField("", element, rules));
    }
    return masked;
  }
  if (value !== null && typeof value === "object") {
    return maskObject(value, rules);
  }
  // A scalar leaf: a value rule matches against its string form.
  for (const { rule, regex } of rules) {
    if (rule.match === "value" && regex.test(typeof value === "string" ? value : JSON.stringify(value))) {
      return applyStrategy(rule.strategy, value);
    }
  }
  return value;
}

async function maskObject(
  value: { [key: string]: MemoryValue },
  rules: readonly { readonly rule: MaskRule; readonly regex: RegExp }[],
): Promise<{ [key: string]: MemoryValue }> {
  const result: { [key: string]: MemoryValue } = {};
  for (const key of Object.keys(value)) {
    result[key] = await maskField(key, value[key] as MemoryValue, rules);
  }
  return result;
}

/** Compile a policy once into matchers, so a batch of records reuses the regular expressions. */
function compile(policy: MaskingPolicy): readonly { readonly rule: MaskRule; readonly regex: RegExp }[] {
  invariant(Array.isArray(policy.rules), "INVALID_MASK", "policy.rules must be an array");
  return policy.rules.map((rule) => ({ rule, regex: compileRule(rule) }));
}

/** Apply a masking policy to a single value, returning a new masked value. */
export async function maskValue(value: MemoryValue, policy: MaskingPolicy): Promise<MemoryValue> {
  const rules = compile(policy);
  return maskField("", value, rules);
}

/**
 * Apply a masking policy to a record, returning a new record with the masked value and metadata and, when the
 * policy declares one, the residency tag stamped on. The id, key, hashes, and timestamps are preserved so the
 * masked record remains addressable.
 */
export async function maskRecord(record: MemoryRecord, policy: MaskingPolicy): Promise<MemoryRecord> {
  const rules = compile(policy);
  const value = await maskField("", record.value, rules);
  const metadata: Record<string, MemoryValue> = {};
  for (const key of Object.keys(record.metadata)) {
    metadata[key] = await maskField(key, record.metadata[key] as MemoryValue, rules);
  }
  return {
    ...record,
    value,
    metadata,
    residency: policy.residency ?? record.residency,
  };
}

/** Mask every record in a batch under one policy. */
export async function maskRecords(
  records: readonly MemoryRecord[],
  policy: MaskingPolicy,
): Promise<readonly MemoryRecord[]> {
  const out: MemoryRecord[] = [];
  for (const record of records) {
    out.push(await maskRecord(record, policy));
  }
  return out;
}
