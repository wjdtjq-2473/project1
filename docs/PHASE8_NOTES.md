# PHASE 8 · 1단계 확인 결과표 (결제 · 스케줄러 · 유료 전환 규정)

확인일: 2026-12-07

표시 규칙: ✅ 공식 문서 원문에서 확인 · 🔎 공식 사이트의 검색 요약만 확인 (원문 미확인, 구현·배포 전 재확인) · ⚠️ 확인 못 함 / 전문가 확인 필요

## 1. 토스페이먼츠 자동결제 — ✅
출처: https://docs.tosspayments.com/reference (자동결제), https://docs.tosspayments.com/guides/v2/billing , https://docs.tosspayments.com/guides/v2/billing/integration

### 흐름
1. 브라우저: SDK `<script src="https://js.tosspayments.com/v2/standard">` → `TossPayments(clientKey)` → `payment({ customerKey })` → `requestBillingAuth({ method: "CARD", successUrl, failUrl, ... })`
   - 카드 등록창이 카드번호·유효기간·생년월일을 받고 **휴대폰 본인인증을 토스가 제공** (SDK 방식).
   - 성공 시 `successUrl`로 `authKey`, `customerKey`가 쿼리로 돌아옴.
2. 서버: `POST /v1/billing/authorizations/issue` `{ authKey, customerKey }` → Billing 객체(`billingKey`, 마스킹된 카드번호 `card.number`, `card.issuerCode` …)
3. 서버(결제일마다): `POST /v1/billing/{billingKey}` `{ amount, customerKey, orderId, orderName, customerEmail?, customerName? }`
   - "자동결제 승인은 최대 60초가 소요됩니다. 타임아웃 값을 최소 60초로 설정하세요."
   - 성공: Payment 객체 / 실패: HTTP 상태 + 에러 객체 (`code`, `message`)
4. 해지·카드 변경: `DELETE /v1/billing/{billingKey}`

### 값 규칙
- `customerKey`: 22~255자. "자동 증가하는 숫자 또는 이메일・전화번호・사용자 아이디와 같이 유추가 가능한 값" 금지 → 무작위 값을 따로 만들어 저장.
- `orderId`: 6~64자, 영문 대소문자·숫자·`-` `_` `=`. 주문마다 고유.
- `billingKey`: 최대 200자. **조회 API 없음** → 반드시 안전하게 저장(우리는 암호화). 형식·길이는 바뀔 수 있으니 형식으로 검사하지 않기.
- 식별자 저장 칸은 64자 이상 준비 (req-res 문서).

### 인증
- 서버: `Authorization: Basic base64("{SECRET_KEY}:")` — 시크릿 키는 서버 전용, 노출 금지.
- 브라우저: 클라이언트 키만 사용 (공개돼도 되는 키).

### 중복 결제 방지
- 헤더 `Idempotency-Key: {UUID v4 등}` 지원 (멱등키 + API 키 + 주소 + 메서드 조합으로 판별). 출처: https://docs.tosspayments.com/blog/what-is-idempotency
- ⚠️ 멱등키 보관 기간은 이번에 원문으로 확인 못 함 → 우리 DB에도 결제 시도 기록(`orderId` 고유)을 남겨 중복을 막는다.

### 계약 · 테스트
- 자동결제는 "리스크 검토 및 추가 계약 후 사용", 정기 구독형만 허용 (StockPilot은 해당).
- 테스트: 회원가입만으로 테스트 키 발급, 사업자번호 불필요, 실제 출금 없음. 자동결제 테스트는 카드 앞 6자리만 유효하면 등록, 휴대폰 인증번호 `000000`. 테스트 환경은 API별 분당 100건 제한.

### 테스트 키 받기 (2026-12-07 재확인 ✅)
출처: https://docs.tosspayments.com/reference/using-api/api-keys , https://docs.tosspayments.com/blog/how-to-test-toss-payments
- 회원가입(이메일만): https://app.tosspayments.com/signup → 개발자센터 API 키 메뉴: https://developers.tosspayments.com/my/api-keys
- 가입만 하면 "개발 연동 체험 상점"으로 테스트 키 발급. 단 "신청 전이라면 개발 연동 체험 상점의 **일부** 테스트 키만 확인할 수 있어요."
- 자동결제(빌링)는 "서비스마다 다른 상점아이디(MID)에 각각 API 개별 연동 키가 발급" → ⚠️ 체험 상점 키로 빌링키 발급이 되는지는 직접 시험해서 확인.
- 키 구분: API 개별 연동 키 `test_ck_` / `test_sk_` (우리가 쓰는 키), 결제위젯 키 `test_gck_` / `test_gsk_` (사용 불가). 테스트 키와 라이브 키를 섞으면 `INVALID_API_KEY`.

### IP 제한 (Vercel에서 문제없음)
출처: https://docs.tosspayments.com/reference/using-api/api-key-access-policy
- API 키 접근 정책은 **선택 사항**. IP 또는 **국가**로 제한 가능 ("서버 IP가 자주 바뀌거나 미리 알기 어려우면 `국가`를 선택하세요").
- → 쿠팡과 달리 **고정 IP 없이** Vercel에서 호출 가능. 운영 시 시크릿 키에 "국가: 대한민국 등" 정책 연결 검토.

### 웹훅
출처: https://docs.tosspayments.com/guides/v2/webhook , https://docs.tosspayments.com/reference/using-api/webhook-events
- 이벤트: `PAYMENT_STATUS_CHANGED`, `BILLING_DELETED` 등. 개발자센터에서 URL 등록.
- 10초 안에 200 응답. 실패 시 최대 7회 재전송(1·4·16·64·256·1024·4096분).
- 서명: `tosspayments-webhook-signature: v1:<base64>,v1:<base64>` → `HMAC-SHA256(보안 키, "{본문}:{transmission-time}")`가 그중 **하나**와 같으면 진짜. 전송 시각이 5분 넘게 차이 나면 처리하지 않기 권장. 결제 웹훅은 검증 후 **결제 조회 API로 금액·상태 재확인**.
- ✅ (2026-12-07 재확인, https://docs.tosspayments.com/reference/using-api/api-keys) "보안 키"는 **API 개별 연동 키에만 발급**되며 "지급대행 요청 본문 JWE 암호화용이면서 웹훅 서명 검증에도 쓰여요". → 개발자센터 API 키 메뉴에서 확인. 웹훅 검증 구현 시 사용.
- 설계: 자동결제 승인은 **동기 응답**으로 결과를 바로 받으므로, 웹훅은 "응답을 놓쳤을 때의 보조 확인" 용도로 쓴다.

## 2. 스케줄러 (Vercel) — 🔎 (문서 사이트가 자동 접속 방지 화면이라 원문 미확인, 우회하지 않음)
출처(검색): https://vercel.com/docs/cron-jobs/usage-and-pricing , https://vercel.com/docs/cron-jobs/manage-cron-jobs , https://vercel.com/docs/schedules
- Hobby(무료) Cron Jobs: **하루 1번**만, 더 자주는 배포 실패. 지정 시각 1시간 안 아무 때나 실행 (예: 1시 → 1:00~1:59).
- `CRON_SECRET` 환경변수를 두면 `Authorization: Bearer <CRON_SECRET>`으로 호출 → 현재 `/api/cron/sync`가 이미 이 방식.
- 🔎 Cron Jobs는 "레거시"로 표시, 새 기능 **Vercel Schedules**가 대체 (Hobby에서 15분마다 가능하다는 요약). 같은 Bearer 방식.
- → 배포(8-4) 때 원문 재확인 후 Cron/Schedules 중 결정. 결제는 하루 1번이면 충분.

## 3. 무료 체험 → 유료 전환 규정 — 🔎 ⚠️ (법령 사이트가 이 환경에서 연결이 끊겨 원문 미확인)
출처(검색): 국가법령정보센터 「전자상거래법」 제13조, 시행령 제20조의2 · 정책브리핑 https://www.korea.kr/news/policyNewsView.do?newsId=148939436
- 법 제13조제6항(요약): 통신판매업자는 **무상 공급 후 유료 정기결제로 전환**되거나 정기결제 대금이 증액될 때, 전환 전에 **일시, 변동 전후 가격, 결제방법**에 대해 소비자 **동의**를 받고, **취소·해지 조건과 방법**을 고지해야 함.
- 시행령 제20조의2(요약): 그 기간은 전환 **전 30일**.
- 과거 보도(약 5년 전): "7일 전까지 고지" → 현행 조문과 다를 수 있음.
- ⚠️ **현행 조문 원문과 정확한 해석은 반드시 직접 또는 전문가에게 확인.** 아래는 보수적인(더 엄격한) 설계안.

### 결정 (2026-12-07): 체험 종료 **7일 전** 안내 + 재동의
- 안내는 7일 전 1번 (메일 + 앱 안 배너). 동의하지 않으면 결제하지 않는다.

### 보수적 설계안
- 가입 시: 카드 등록(빌링키 발급, 결제 없음) + 화면에 **전환 일시·금액·결제 수단·해지 방법**을 분명히 표시.
- 전환 전(예: 7일 전): 전환 안내 메일 + 앱 안 배너 → **"유료 전환에 동의" 버튼**으로 다시 동의를 받음.
- 동의가 없으면 **결제하지 않고** 체험 종료 → 기능 제한(데이터 보존). 언제든 동의하면 그때 결제·재개.
- 해지 버튼은 언제나 1번 클릭 거리에 둔다.
