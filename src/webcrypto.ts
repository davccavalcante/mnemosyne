/**
 * Node-free Web Crypto helpers shared by the identity, signing, and audit layers. Everything here uses the global
 * `crypto.subtle`, `btoa`, and `atob`, which are available in Node 20+, modern browsers, and edge runtimes, so the
 * cryptographic core carries no `node:crypto` import and runs anywhere.
 */

import { utf8 } from "./canonical";
import { invariant } from "./errors";

/** The global SubtleCrypto, or a clear error if the runtime lacks Web Crypto. */
export function subtle(): SubtleCrypto {
  const cryptoObject = (globalThis as { crypto?: Crypto }).crypto;
  invariant(
    cryptoObject !== undefined && cryptoObject.subtle !== undefined,
    "INVALID_STATE",
    "Web Crypto SubtleCrypto is unavailable in this runtime",
  );
  return cryptoObject.subtle;
}

/** Encode bytes as unpadded base64url. */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Decode unpadded base64url back into bytes. */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const remainder = text.length % 4;
  const padded = remainder === 0 ? text : text + "=".repeat(4 - remainder);
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function toHex(buffer: ArrayBuffer): string {
  let hex = "";
  for (const byte of new Uint8Array(buffer)) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

/** Raw SHA-256 digest bytes of a UTF-8 string. */
export async function sha256Bytes(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const digest = await subtle().digest("SHA-256", utf8(text));
  const view = new Uint8Array(new ArrayBuffer(digest.byteLength));
  view.set(new Uint8Array(digest));
  return view;
}

/** SHA-256 of a UTF-8 string, as a lowercase hex digest. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await subtle().digest("SHA-256", utf8(text));
  return toHex(digest);
}
