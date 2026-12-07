import "server-only";
import { ConfigError, getSupabasePublicEnv } from "@/lib/env";

/**
 * Server-only secrets. This module can never be bundled for the browser
 * (`server-only` fails the build if a Client Component imports it).
 * Never log the values returned here.
 */

export function getSupabaseSecretKey() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) {
    throw new ConfigError("SUPABASE_SECRET_KEY가 설정되지 않았습니다. .env.local에 서버 전용 Secret key를 입력하세요.");
  }
  return { url: getSupabasePublicEnv().url, secretKey: key };
}

/** 32-byte AES key, given base64-encoded in CREDENTIALS_ENCRYPTION_KEY. */
export function getCredentialsEncryptionKey(): { key: Buffer; version: number } {
  const raw = process.env.CREDENTIALS_ENCRYPTION_KEY;
  if (!raw) {
    throw new ConfigError("CREDENTIALS_ENCRYPTION_KEY가 설정되지 않았습니다. .env.local에 암호화 키를 입력하세요.");
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new ConfigError("CREDENTIALS_ENCRYPTION_KEY는 base64로 인코딩된 32바이트 값이어야 합니다.");
  }
  return { key, version: 1 };
}

export type CoupangMode = "mock" | "live";

/** Anything other than an explicit "live" runs in mock (test data) mode. */
export function getCoupangMode(): CoupangMode {
  return process.env.COUPANG_MODE === "live" ? "live" : "mock";
}

/** True when the server has what the Coupang integration needs. */
export function isIntegrationConfigured() {
  try {
    getSupabaseSecretKey();
    getCredentialsEncryptionKey();
    return true;
  } catch {
    return false;
  }
}

/** Shared secret for the scheduled sync endpoint. Null when not set (endpoint disabled). */
export function getCronSecret(): string | null {
  const s = process.env.CRON_SECRET;
  return s && s.length >= 16 ? s : null;
}

export type EmailMode = "mock" | "resend";

/**
 * E-mail sending mode. Anything other than an explicit "resend" is the test
 * mode: nothing leaves the server, mails are kept in the in-app outbox.
 */
export function getEmailMode(): EmailMode {
  return process.env.EMAIL_MODE === "resend" ? "resend" : "mock";
}

/** Resend API key (server only). Null when not set. Never log it. */
export function getResendApiKey(): string | null {
  const k = process.env.RESEND_API_KEY;
  return k && k.trim() !== "" ? k.trim() : null;
}

/**
 * Sender. Without a verified domain only Resend's test sender works, and it
 * can deliver only to the Resend account owner's own address (official docs).
 */
export const RESEND_TEST_SENDER = "StockPilot <onboarding@resend.dev>";
export function getEmailFrom(): string {
  const f = process.env.EMAIL_FROM;
  return f && f.trim() !== "" ? f.trim() : RESEND_TEST_SENDER;
}
