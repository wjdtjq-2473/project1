import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { credentialContext, decryptSecret, DecryptionError, encryptSecret, payloadKeyVersion } from "./credentials";

const key = randomBytes(32);
const ctx = credentialContext("11111111-1111-4111-8111-111111111111", "secret_key");

describe("credential encryption", () => {
  it("round-trips a secret", () => {
    const enc = encryptSecret("my-secret-value", key, 1, ctx);
    expect(enc).not.toContain("my-secret-value");
    expect(decryptSecret(enc, key, ctx)).toBe("my-secret-value");
    expect(payloadKeyVersion(enc)).toBe(1);
  });

  it("uses a fresh IV every time", () => {
    expect(encryptSecret("same", key, 1, ctx)).not.toBe(encryptSecret("same", key, 1, ctx));
  });

  it("fails with a different key", () => {
    const enc = encryptSecret("s", key, 1, ctx);
    expect(() => decryptSecret(enc, randomBytes(32), ctx)).toThrow(DecryptionError);
  });

  it("fails when moved to another user or column (AAD)", () => {
    const enc = encryptSecret("s", key, 1, ctx);
    expect(() => decryptSecret(enc, key, credentialContext("22222222-2222-4222-8222-222222222222", "secret_key"))).toThrow(DecryptionError);
    expect(() => decryptSecret(enc, key, credentialContext("11111111-1111-4111-8111-111111111111", "access_key"))).toThrow(DecryptionError);
  });

  it("fails when tampered or malformed, without leaking details", () => {
    const enc = encryptSecret("secret", key, 1, ctx);
    const parts = enc.split(".");
    const flipped = Buffer.from(parts[3], "base64url");
    flipped[0] ^= 1;
    parts[3] = flipped.toString("base64url");
    expect(() => decryptSecret(parts.join("."), key, ctx)).toThrow("CREDENTIAL_DECRYPT_FAILED");
    expect(() => decryptSecret("garbage", key, ctx)).toThrow(DecryptionError);
    expect(payloadKeyVersion("garbage")).toBeNull();
  });

  it("rejects keys that are not 32 bytes", () => {
    expect(() => encryptSecret("s", randomBytes(16), 1, ctx)).toThrow("INVALID_KEY_LENGTH");
  });
});
