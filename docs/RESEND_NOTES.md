# Resend 확인 결과표 (PHASE 7.5 · 1단계)

확인일: 2026-12-07 · 출처: Resend 공식 문서 (`resend.com/docs`)

표시 규칙: ✅ 공식 문서에서 확인 · ⚠️ 문서에 없거나 애매함 (추측 금지)

## 1. 기본 · 인증 — ✅
출처: https://resend.com/docs/api-reference/introduction
- 주소: `https://api.resend.com` (HTTPS만)
- 인증: `Authorization: Bearer re_xxxxxxxxx` (API 키)
- `User-Agent` 헤더 필수 (없으면 403, 코드 1010). 공식 SDK는 자동으로 넣음.
- 공식 권장: API를 직접 부르기보다 공식 SDK(`resend` 패키지) 사용.

## 2. 메일 보내기 — ✅
출처: https://resend.com/docs/api-reference/emails/send-email
- SDK: `resend.emails.send({ from, to, subject, html, text }, { idempotencyKey })` → `{ data, error }`
- 필수: `from` (`이름 <주소>` 형식 가능), `to` (최대 50개), `subject`
- `text`를 안 주면 `html`에서 자동 생성.
- 성공 응답: `{ "id": "49a3999c-..." }`

## 3. 중복 발송 방지 (Idempotency Key) — ✅
출처: https://resend.com/docs/dashboard/emails/idempotency-keys
- 헤더 `Idempotency-Key` (SDK 옵션 `idempotencyKey`), 최대 256자, **24시간** 보관.
- 같은 키로 다시 보내면 다시 발송하지 않고 같은 응답을 돌려줌 → 재시도해도 안전.
- 권장 형식 예: `<event-type>/<entity-id>`
- 24시간이 지나면 다시 발송될 수 있음 → **우리 DB에도 발송 기록을 남겨 중복을 막아야 함.**

## 4. 도메인 없이 보내기 — ✅ (가장 중요)
출처: https://resend.com/docs/api-reference/errors , https://resend.com/docs/send-with-nextjs
- 테스트용 보내는 주소 `onboarding@resend.dev`는 **테스트 전용** ("Do not use … in production").
- 도메인 인증 없이 보내면 **Resend에 가입한 본인 이메일로만** 보낼 수 있음:
  > "You can only send testing emails to your own email address … To send emails to other recipients, please verify a domain"
- → **도메인이 없으면 고객에게 실제로 보낼 수 없음.** 본인 주소로 테스트만 가능.
- 실제 운영: 도메인 구입 후 Resend에서 도메인 인증(DNS 설정) 필요.

## 5. 테스트용 받는 주소 — ✅
출처: https://resend.com/docs/knowledge-base/what-email-addresses-to-use-for-testing
- `delivered@resend.dev`(도착), `bounced@resend.dev`(반송), `complained@resend.dev`(스팸 신고)
- `@example.com`, `@test.com`으로 보내면 422 오류로 막힘.

## 6. 호출 제한 · 무료 한도 — ✅
출처: https://resend.com/docs/api-reference/rate-limit , https://resend.com/docs/knowledge-base/account-quotas-and-limits
- 초당 **10번** (팀 전체). 넘으면 429 + `retry-after` 헤더.
- 무료: **하루 100통, 한 달 3,000통** (받는 사람 1명 = 1통). 하루 기준은 UTC 0시에 초기화.
- 한도 초과: 429 `daily_quota_exceeded` / `monthly_quota_exceeded`. Resend가 대신 다시 보내 주지 않음.

## 7. 오류 코드 (발송 관련) — ✅
출처: https://resend.com/docs/api-reference/errors
- 400/422: 잘못된 값 · 401: 키 없음/잘못됨 · 403: 키 오류, 도메인 미인증, 본인 외 주소로 테스트 발송
- 429: 너무 많은 요청 또는 한도 초과 · 5xx: Resend 서버 문제

## 남은 확인 사항
- ⚠️ 실제 발송은 사용자의 Resend 키로만 확인 가능 (이 환경에는 키 없음 · `api.resend.com` 미허용).
