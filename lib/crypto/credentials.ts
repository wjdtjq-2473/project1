import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM encryption for third-party API credentials.
 *
 * Output format: "v<version>.<iv>.<tag>.<ciphertext>" (base64url parts).
 * `context` is bound as additional authenticated data (AAD), so a ciphertext
 * copied to another user or another column fails to decrypt.
 */
const IV_BYTES = 12;

export class DecryptionError extends Error {
  constructor() {
    super("CREDENTIAL_DECRYPT_FAILED");
    this.name = "DecryptionError";
  }
}

export function encryptSecret(plaintext: string, key: Buffer, version: number, context: string): string {
  if (key.length !== 32) throw new Error("INVALID_KEY_LENGTH");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [`v${version}`, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptSecret(payload: string, key: Buffer, context: string): string {
  const parts = payload.split(".");
  if (parts.length !== 4 || !/^v\d+$/.test(parts[0])) throw new DecryptionError();
  try {
    const [, iv, tag, ciphertext] = parts.map((p, i) => (i === 0 ? Buffer.alloc(0) : Buffer.from(p, "base64url")));
    if (iv.length !== IV_BYTES || tag.length !== 16) throw new DecryptionError();
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    // Never surface library error text: it could hint at the key or payload.
    throw new DecryptionError();
  }
}

/** Version number written in front of a payload, or null when malformed. */
export function payloadKeyVersion(payload: string): number | null {
  const m = /^v(\d+)\./.exec(payload);
  return m ? Number(m[1]) : null;
}

/** AAD used for integration credentials. */
export function credentialContext(userId: string, field: "access_key" | "secret_key") {
  return `stockpilot:integrations:${userId}:${field}`;
}
