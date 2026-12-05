// Checks the server-only settings in .env.local WITHOUT printing any key.
// Usage (in the project folder): node scripts/check-server-keys.mjs
import { readFileSync } from "node:fs";

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
  if (m) env[m[1]] = m[2].replace(/\s+#.*$/, "").trim().replace(/^["']|["']$/g, "");
}

const say = (ok, msg) => console.log(`${ok ? "OK  " : "FAIL"}  ${msg}`);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const secret = env.SUPABASE_SECRET_KEY;
const enc = env.CREDENTIALS_ENCRYPTION_KEY;

say(Boolean(url), "NEXT_PUBLIC_SUPABASE_URL 있음");
say(Boolean(secret), "SUPABASE_SECRET_KEY 있음");
if (secret && !secret.startsWith("sb_secret_")) console.log(`WARN  SUPABASE_SECRET_KEY가 sb_secret_로 시작하지 않습니다 (길이 ${secret.length}자). Publishable key를 넣지 않았는지 확인하세요.`);
say(Boolean(enc), "CREDENTIALS_ENCRYPTION_KEY 있음");
if (enc) say(Buffer.from(enc, "base64").length === 32, "CREDENTIALS_ENCRYPTION_KEY가 32바이트 base64 값");
say(env.COUPANG_MODE === "mock", "COUPANG_MODE=mock");

if (url && secret) {
  try {
    const res = await fetch(`${url}/rest/v1/integrations?select=id&limit=1`, {
      // New sb_secret_ keys go only in "apikey"; legacy JWT keys also need Authorization.
      headers: secret.startsWith("sb_") ? { apikey: secret } : { apikey: secret, Authorization: `Bearer ${secret}` },
    });
    let code = "";
    try {
      code = (await res.json())?.code ?? "";
    } catch {}
    const hint =
      res.status === 200 ? "Secret key로 DB 접근 성공"
      : res.status === 401 ? "Secret key가 틀렸거나 삭제된 키입니다 (새 키를 다시 복사하세요)"
      : res.status === 403 || code === "42501" ? "Secret key는 맞지만 테이블 권한이 없습니다"
      : res.status === 404 ? "integrations 테이블을 찾을 수 없습니다"
      : "예상하지 못한 응답";
    say(res.status === 200, `Supabase 응답 ${res.status}${code ? ` (${code})` : ""}: ${hint}`);
  } catch {
    say(false, "Supabase에 접속하지 못했습니다 (인터넷 또는 URL 확인)");
  }
}
