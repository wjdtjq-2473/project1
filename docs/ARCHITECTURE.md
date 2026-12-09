# StockPilot 아키텍처와 결정 사항

## 확정된 결정 (사용자 승인)
| 항목 | 결정 |
|---|---|
| 지원 범위 | 초기 버전은 **판매자배송 상품만** 지원. 로켓그로스는 추후 지원 |
| 상태 판정 | 재고 부족 → 데이터 부족 → 발주 필요 → 주의 → 정상 순서로 판정 (아래, PHASE 3에서 순서 조정) |
| 반품 | 반품 완료 시 **자동 복구하지 않음**. "반품 확인 필요"로 표시하고 사용자가 확인하면 복구 |
| 쿠팡 실재고 변경 | 하지 않음 (주문 수집과 내부 재고 계산만) |
| 렌더링 | Next.js 16 `cacheComponents` 미사용 (모든 앱 화면이 사용자별 동적 화면이라 이득이 적고 복잡도만 늘어남) |

### 재고 상태 판정
- 일평균 판매량 = 최근 30일 판매량 / 30
- 재발주 기준 = 일평균 × 리드타임 + 안전 재고
- 목표 재고 = 일평균 × (리드타임 + 7) + 안전 재고
- 추천 발주량 = max(0, 목표 재고 − 현재 재고)

| 상태 | 조건 (위에서부터 먼저 맞는 것) |
|---|---|
| 재고 부족 | 현재 재고 ≤ 안전 재고 (0 이하 포함). 판매 데이터 없이도 판단 가능하므로 가장 먼저 확인 |
| 데이터 부족 | 판매 기록 수집 기간 14일 미만 또는 최근 30일 판매 0건 |
| 발주 필요 | 현재 재고 ≤ 재발주 기준 |
| 주의 | 예상 소진일 ≤ 리드타임 + 7일 |
| 정상 | 그 외 |

- 반올림: 재발주 기준·목표 재고는 올림 (부족하게 발주하지 않도록), 예상 소진일은 내림
- 구현: `lib/inventory/calc.ts` (단위 테스트 `tests/unit/inventory-calc.test.ts`)
- 상품 목록의 간단 재고 상태(`products.stock_state`, DB 자동 계산): 품절(≤0) / 재고 부족(≤안전 재고) / 정상

### 주문 → 재고 반영 규칙 (쿠팡 상태 코드는 PHASE 7에서 공식 문서로 연결)
| 내부 상태 | 재고 | event_key |
|---|---|---|
| paid / preparing / shipping / delivered | 처음 확인 시 1회 차감 | `sale:<order_item_id>` |
| canceled (차감된 적 있음) | 1회 복구 | `cancel:<order_item_id>` |
| returned | 자동 반영 없음 → 사용자 확인 후 복구 | `return_restock:<order_item_id>` |

## 구조
```
app/(auth)        로그인·회원가입·비밀번호 재설정 (Server Actions)
app/(app)         로그인 후 화면 (layout에서 requireUser)
app/auth/confirm  인증 메일 링크 처리
proxy.ts          세션 쿠키 갱신 + 1차 리다이렉트 (보안 경계 아님)
lib/auth          세션(DAL), 입력 검증, 오류 메시지
lib/supabase      server / browser / proxy 클라이언트
lib/data          DB 조회 함수 (서버 전용)
supabase/migrations  스키마, RLS, DB 함수
tests/unit, tests/db 단위 테스트, DB 보안 테스트
lib/env.server     서버 전용 비밀값 (server-only, 브라우저 번들 불가)
lib/supabase/admin Secret key 클라이언트 (RLS 우회 → 모든 쿼리에 user_id 조건 필수)
lib/crypto         AES-256-GCM 암호화 (AAD = 사용자+컬럼)
lib/coupang        Provider 인터페이스, mock / live(PHASE 7 전까지 '준비 중' 오류)
lib/integrations   연결·테스트·해제·상품 동기화 서비스 (서버 전용)
lib/inventory      재고 계산 순수 함수
```
이후 단계: `lib/sync` (주문 수집, 스케줄러).

## 쿠팡 연동 (PHASE 4, Mock)
- 키 저장: 서버에서 AES-256-GCM 암호화 → `integrations.*_encrypted`. 형식 `v1.iv.tag.ciphertext`.
  AAD에 user_id와 컬럼명을 넣어, 암호문을 다른 사용자/컬럼으로 옮기면 복호화 실패.
- 브라우저로는 키를 절대 돌려보내지 않음(입력칸은 항상 빈칸, "비워 두면 저장된 키 사용").
  e2e 테스트가 브라우저가 받은 모든 응답에 키 문자열이 없는지 검사.
- 연결 해제: 암호화된 키 삭제. 불러온 쿠팡 옵션과 상품 연결은 유지.
- 상품 동기화: `sync_logs`에 running 기록(사용자당 1개, 10분 지난 running은 실패 처리) →
  provider.listProducts → `coupang_items` upsert (`user_id, data_source, vendor_item_id` 기준).
  upsert는 `product_id`를 건드리지 않으므로 기존 연결 유지.
- 상품 연결: **자동 연결 없음**(상품명 일치도 무시). 사용자가 옵션별로 내 상품을 고르거나
  "새 상품으로 등록"(이름·옵션 미리 채움, 저장 후 연결). DB 복합 외래키로 남의 상품 연결 불가.
- Mock 데이터는 쿠팡 응답 형식이 아니라 **내부 형식**(`lib/coupang/types.ts`). 실제 형식 매핑은 PHASE 7.
- Mock 오류 체험: Vendor ID `MOCK-AUTH-ERROR`(인증 오류), `MOCK-API-ERROR`(API 오류).

## 재고 변경 경로 (모두 stock_movements에 기록)
| 경로 | 함수 | 호출 주체 |
|---|---|---|
| 상품 등록 시 초기 재고 | 트리거 `record_initial_stock` | DB |
| 수량 더하기/빼기 | `apply_stock_movement(..., 'manual_adjust', ...)` | 로그인 사용자 |
| 실사 재고로 맞추기 | `set_stock_level` (DB 안에서 차이 계산, 경쟁 상태 없음) | 로그인 사용자 |
| 주문 판매/취소 (PHASE 5) | `reconcile_order_stock(user)` → 내부 `stock_movement_internal` | 서버(동기화 후), 본인(옵션 연결 후) |
| 반품 재입고 (PHASE 5) | `confirm_return_restock(order_item)` | 로그인 사용자 (확인 버튼) |
| 테스트 데이터 정리 (PHASE 6) | `purge_test_data(user)` → 상품별 Mock 주문 순변동을 `test_cleanup` 1행으로 되돌림 | 로그인 사용자 ('삭제' 입력 확인) |

수동 조정 폼은 제출마다 1회용 키(UUID)를 만들어 `event_key`로 사용하므로, 같은 요청이 두 번 처리돼도 한 번만 반영된다.

## 주문 → 재고 (PHASE 5)
- 주문 동기화: 최근 30일 주문을 매번 다시 확인 (반품 등 늦게 바뀌는 상태 반영). `orders`/`order_items` upsert,
  구매자 개인정보는 저장하지 않음. 옵션 매칭은 vendorItemId → `coupang_items`로만.
- `reconcile_order_stock`(멱등): ① 아직 차감 안 된 줄은 옵션의 현재 연결 상품을 따름
  ② 취소 아닌 줄 & 상품 등록(tracking_started_at) 이후 주문 → `sale:<id>` 1회 차감
  ③ 차감 후 취소 → `cancel:<id>` 1회 복구 (차감했던 그 상품에).
- 상품 등록 전 주문(A안 승인): 재고에서 빼지 않고 판매량 통계에만 사용.
- 반품: 자동 재입고 없음. 사용자가 확인하면 `return:<id>` 1회.
- 판매량 통계: `product_sales_since`, `daily_sales_since` (security invoker → RLS 적용, 취소·반품 제외).
- 판매 기록 기간 = min(상품 등록일, 처음 성공한 주문 동기화의 range_from). 14일 미만이면 '데이터 부족'.
- 알려진 한계: 부분 취소(수량 변경)는 PHASE 7에서 쿠팡 공식 형식 확인 후 처리. 반품 재입고는 사용자 판단.

## 요금제 · 발주 추천 · 자동 동기화 (PHASE 6)
- 요금제: Basic 9,900원 / 상품 50개, Pro 19,900원 / 무제한(`max_products` NULL). 기능은 같고 상품 수만 다름. 무료 요금제 없음.
  신규 가입은 Basic `trialing` 30일(카드 없음, PHASE 8-3).
  앱 코드는 `lib/plans.ts`의 `isAtProductLimit`만 사용 (JS에서 `count >= null`이 true가 되는 실수 방지).
- 발주 추천 `/reorder`: 판매 중 상품만, 급한 순서(재고 부족 → 발주 필요 → 주의 → 남은 일수 적은 순).
  CSV `/reorder/export`: 로그인 필수, UTF-8 BOM, `= + - @`로 시작하는 글자는 앞에 `'`를 붙여 수식 실행 방지.
- 자동 동기화: `/api/cron/sync?job=orders|products` (Bearer `CRON_SECRET`, 상수 시간 비교, 미설정 시 503).
  주문 1시간, 상품 하루 간격. 실패하면 다음 실행에서 재시도(`trigger_source='retry'`, `attempt` 증가),
  3번 연속 실패하면 `auto_sync_paused_at` 설정 → 사용자가 '다시 시작'. 성공하면 실패 횟수 0.
  다른 동기화가 실행 중이거나 연결이 안 된 경우는 실패로 세지 않음. `api_error`(일시적)는 재시도 대상, `auth_error`는 키 재입력 필요.
  **스케줄러(예: Vercel Cron) 연결은 PHASE 8**에서 공식 문서 확인 후. 지금은 '지금 자동 동기화 실행(테스트)' 버튼으로만 실행.
- 목록 조회는 1,000행씩 나눠 읽음 (Supabase API 한 번 응답 최대 행 수 대비, Pro 무제한 대응).

## 재고 부족 이메일 알림 (PHASE 7.5)
- 근거: `docs/RESEND_NOTES.md` (Resend 공식 문서 확인 결과표).
- 모드: `EMAIL_MODE=resend` + `RESEND_API_KEY`일 때만 실제 발송. 그 밖에는 테스트 모드(발송 없음, `email_logs`에 저장해 설정 화면 '보낸 메일함(테스트)'에 표시).
- 도메인 미인증이면 보내는 주소는 `onboarding@resend.dev` → **Resend 가입 본인 주소로만** 도착 (공식 제한). 도메인 인증 후 `EMAIL_FROM` 설정.
- 규칙 (`lib/notifications/stock-alert.ts`): 단계 none < reorder(발주 필요) < stockout(재고 부족).
  올라갈 때만 알림, 내려가면 저장 단계만 낮춤(정상이면 삭제) → 다시 나빠지면 다시 알림. 한 번의 확인에서 나빠진 상품은 메일 1통으로 묶음.
- `escalate_stock_alerts()` (서버 전용 DB 함수): 상품 행을 잠그고 단계 저장 + 새로 나빠진 것만 반환 → 동시에 두 번 실행돼도 한 번만 알림.
- 알림을 꺼도 단계는 계속 기록 → 다시 켤 때 예전 상품이 한꺼번에 오지 않음. 비활성 상품은 알림 없음.
- 확인 시점 (`checkStockAlerts`): 주문 동기화(수동·자동), 상품 등록/수정, 재고 조정, 반품 재입고, 옵션 연결, 테스트 데이터 정리 뒤.
  실패해도 원래 작업은 실패시키지 않음 (로그에는 짧은 코드만).
- 발송: 로그 먼저 기록(pending) → 로그 id로 Resend 중복 방지 키(`stock-alert/<id>`) → 결과 기록. 429·5xx·네트워크 오류는 같은 키로 1번 재시도, 한도 초과는 재시도 안 함.
- 메일의 상품명은 HTML 이스케이프, 제목은 한 줄로. 보낸 메일함은 본문을 글자로만 표시(HTML로 렌더링하지 않음).
- 표: `notification_settings`(본인 행 읽기/쓰기), `stock_alert_state`·`email_logs`(본인 읽기만, 쓰기는 서버만).

## 실제 쿠팡 연동 (PHASE 7, 검증 전 베타)
- 근거: `docs/COUPANG_API_NOTES.md` (공식 문서 확인 결과표). 문서에 없는 필드·주소는 쓰지 않음.
- 켜는 조건: `COUPANG_MODE=live` **그리고** `COUPANG_LIVE_BETA=true`. 아니면 요청을 보내지 않고 안내 문구만 반환.
- `lib/coupang/signing.ts`: 공식 예제와 같은 HMAC (테스트 값은 공식 Python 예제 로직으로 따로 계산).
- `lib/coupang/http.ts`: **GET만**, 허용 경로 4개(상품 목록·상세, 발주서, 반품/취소 요청)만. 재고·가격·판매상태·주문 처리 API는 보낼 수 없음.
  429/5xx/네트워크 오류는 최대 3번(Retry-After 존중), 401→인증 오류, 403 "Not allowed IP"→IP 안내. 응답 본문·키는 오류/로그에 넣지 않음.
  16자리 이상 정수는 문자열로 읽음 (공식 예시 shipmentBoxId가 JS 숫자 한계를 넘음).
- `lib/coupang/live.ts`: 발주서는 상태 6개를 따로 조회(31일 창, nextToken), 줄 = (shipmentBoxId, vendorItemId).
  수량 = shippingCount, 취소 = cancelCount(확정분만). 반품/취소 요청 목록은 7일 창으로 조회해 기존 줄에 반영.
  구매자 이름·전화·주소는 읽지 않음.
- 부분 취소: `order_items.canceled_quantity`. 판매는 전체 수량 1회 차감, 취소분은 누적 목표치마다 1회 복구
  (`cancel:<줄>:<누적>`), 줄어든 값은 무시. 통계·반품 재입고는 취소분 제외.
- API 키 만료일: 입력값 또는 저장일+180일(추정). 14일 전부터 대시보드·연동 화면에 경고.
- 고정 IP: 쿠팡은 등록 IP만 허용 (자체개발 최대 10개, 연동업체 최대 20개). Vercel 서버리스는 고정 IP가 없으므로
  실제 운영 전에 고정 IP 워커/프록시가 필요 (PHASE 8에서 결정).

## 보안 계층 (3중)
1. **proxy.ts**: 로그인 안 한 사용자를 로그인 화면으로 보냄 (편의 기능)
2. **requireUser()**: 모든 보호 페이지와 Server Action에서 Supabase Auth 서버로 사용자 재확인
3. **DB (RLS + 권한)**: 최종 방어선. 화면 코드에 버그가 있어도 남의 데이터는 읽고 쓸 수 없음
   - 테이블 권한은 전부 회수한 뒤 필요한 것만 부여
   - `products.current_stock`은 직접 수정 불가, `apply_stock_movement()`로만 변경
   - `subscriptions`는 읽기만 가능 (요금제 변경은 서버/결제 전용)
   - `integrations`의 암호화 키 컬럼은 브라우저 역할로 SELECT 불가
   - 복합 외래키 `(id, user_id)`로 다른 사용자 데이터와 연결 자체가 불가
   - 요금제 상품 한도는 DB 트리거로 강제

> ⚠️ 새 마이그레이션에서 테이블을 추가할 때: Supabase는 새 테이블에 anon/authenticated 권한을
> 기본으로 부여하므로, 반드시 `revoke all ... from anon, authenticated` 후 필요한 권한만 grant하고 RLS를 켤 것.

## 로컬 테스트 환경
- `npm test`: 단위 테스트 + (TEST_DATABASE_ADMIN_URL 설정 시) DB 보안 테스트
- `scripts/local-stack/start.sh`: GoTrue + PostgREST + 게이트웨이로 만든 테스트용 미니 Supabase (개발 전용).
  `supabase start`(Docker)를 쓸 수 있으면 그쪽이 더 정확함. `supabase/config.jsonc`는 그 설정.
- `scripts/e2e/phase3.e2e.cjs`: 실제 브라우저(Playwright)로 회원가입~상품 관리 전 과정 자동 확인
- `scripts/e2e/phase4.e2e.cjs`: 쿠팡 Mock 연결·오류·동기화·연결/해제·사용자 격리·키 유출 여부 확인
- `scripts/e2e/phase5.e2e.cjs`: 주문 동기화 → 재고 차감·중복 방지·등록 전 주문 제외·반품 재입고·예측·대시보드 그래프
- `scripts/e2e/phase7_5.e2e.cjs`: 테스트 모드 표시, 설정 저장/검증, 테스트 메일, 재고 부족 알림 1회·재알림·끄기, 주문 동기화 알림, 다른 고객 차단
- `scripts/e2e/phase7.e2e.cjs`: 부분 취소 반영·표시, 키 만료일 표시/경고/추정, `--live-off`로 실제 모드 안전장치 확인
- `scripts/e2e/phase8.e2e.cjs`: 카드 없이 체험 시작·7일 전 안내(카드+동의 요청)·체험 중 카드 등록·동의/미동의·카드 없이 종료·재활성화·월 결제·실패 재시도·해지·요금제 변경·동시 실행 중복 결제 방지
- `scripts/e2e/phase8_3.e2e.cjs`: 가입 → 쿠팡 연결(자동 불러오기) → 상품 한 번에 만들기 → 품절 위험·손해 금액 → 판매가 입력 → 사용 가이드. 두 번째 인자로 `public/guide`를 주면 가이드 그림을 다시 만듦
- `scripts/e2e/phase6.e2e.cjs`: 요금제·발주 추천·CSV(수식 방지)·자동 동기화(재시도·일시 중지·cron 인증)·테스트 데이터 정리·사용자 격리

## 구독 결제 (PHASE 8-2, 테스트 모드만)
- 결정·근거: `docs/PAYMENT_COMPARISON.md`, `docs/PHASE8_NOTES.md` (토스페이먼츠 직접 연동, 확인한 API만 사용).
- 상태: 가입 → `trialing`(30일, 카드 없음) → 종료 7일 전 안내(카드 등록 + 유료 전환 동의 요청) → `active` / `past_due`(7일 재시도) → `expired`·`canceled`(보기만 가능, 데이터 보관).
  `incomplete`는 8-2 때 카드 단계에서 멈춘 계정용으로만 남음(8-3 마이그레이션이 모두 체험으로 바꿈).
- `lib/billing/policy.ts`: 순수 규칙(날짜 계산 KST, 다음 할 일 결정, orderId). `provider.ts`(가상 결제) · `toss.ts`(테스트 키, 60초 이상 타임아웃, `Idempotency-Key`).
- `lib/billing/service.ts`: 카드 등록(빌링키 AES-256-GCM 암호화 저장, 카드번호 미저장), 동의, 해지, 요금제 변경, 결제 실행, 결과 불명확 시 주문번호로 재확인.
- 중복 결제 방지: 결제 전 `payments` 행 먼저 기록 + `order_id` 고유 + 결제일마다 "진행 중/완료" 1건만 허용하는 고유 인덱스.
- 매일 실행: `/api/cron/billing` (`CRON_SECRET`). 테스트 도구: '구독 및 결제' 화면의 지금 실행 · 하루 지나게 하기 · 다음 일정으로 건너뛰기.
- 보기만 가능: 서버 액션에서 차단 + DB 트리거(`enforce_write_access`)로 사용자 로그인으로 직접 바꾸는 것도 차단. 자동 동기화·재고 알림도 멈춤.
- 웹훅: 미구현(보안 키 발급 위치 ⚠️ 미확인). 결제는 동기 응답으로 결과를 받음.

## 5분 온보딩과 손해 금액 (PHASE 8-3)
- 쿠팡 연결 성공 → 같은 요청에서 상품·최근 30일 주문을 불러옴(실패해도 연결은 유지) → 미연결 옵션이 있으면 `/integrations/bulk`로 이동.
- `/integrations/bulk`: 미연결 옵션마다 지금 재고(필수)·판매가·매입 단가(선택)를 받아 상품을 만들고 **그 옵션(vendor_item_id)에만** 연결. 이름으로 묶지 않음. SKU = `CP-<옵션ID>`.
  사용자 세션으로 실행 → RLS·요금제 상한 트리거·보기만 가능 트리거가 그대로 적용. 만든 뒤의 주문만 재고에서 빠짐(`tracking_started_at`), 지난 30일은 판매량 통계에만.
- `estimateStockoutLoss()` (`lib/inventory/calc.ts`): 못 파는 양 = max(0, 하루 평균 × 리드타임 − 현재 재고), 매출 = × 판매가, 이익 = × (판매가 − 매입 단가). 판매 데이터가 부족하면 계산하지 않음.
- 대시보드: '시작하기' 4단계(모두 끝나면 숨김) + '품절 위험 상품 N개 · 약 OO원' 카드. 발주 추천에 '놓칠 수 있는 매출' 열·합계.
- 사용 가이드 `/guide`: 로그인 없이 열림, 인쇄용 CSS, 그림은 `public/guide`(Mock 화면, E2E가 생성).

## 판매 급증 알림 (PHASE 9)
- `detectSalesSpike()` (`lib/inventory/spike.ts`): 최근 3일(72시간) 하루 판매 ≥ 평소 하루 판매 × 2, 최근 3일 5개 이상, 판매 기록 14일 이상.
  평소 = (30일 판매 − 3일 판매) ÷ (min(30, 기록 일수) − 3). 평소 판매가 0이면 '거의 안 팔리다가 급증'(배수 없음).
- 화면: 대시보드 주황색 '판매 급증 N개' 카드(지금 속도로 며칠 남았는지, 리드타임보다 빨리 떨어지면 빨간 안내), 재고·발주 화면의 '급증' 표시.
  초록색 '품절 위험 없음' 카드도 급증 상품이 있으면 따로 확인하라고 안내.
- 추천 발주량은 바꾸지 않음(30일 평균 유지): 급증은 일시적일 수 있어 판매자가 판단.
- 알림: `checkStockAlerts()`가 재고 단계 검사와 함께 실행 → `mark_sales_spikes()`가 새로 급증한 상품만 돌려줌(급증이 끝나면 기록 삭제 → 다음 급증에 다시 알림).
  설정 `notify_spike`(기본 켜짐), 메일 종류 `sales_spike`. 끄면 메일만 멈추고 화면 표시는 유지.
- Mock 판매자 ID `MOCK-SPIKE`: 첫 옵션이 최근 며칠 4배로 팔림(시험용).
- 로켓그로스 재고 API가 주는 `SALES_COUNT_LAST_THIRTY_DAYS`만으로는 3일 판매를 알 수 없음 → 로켓그로스 지원 시 주문 API(`rg/orders`)가 필요(`docs/COUPANG_API_NOTES.md` 7장).

## 배포와 고정 IP (설계 방향)
- 웹 앱: Vercel.
- 쿠팡 API 호출: 고정 IP가 필요할 가능성이 높음(PHASE 7에서 공식 문서로 확인).
  Vercel 서버리스의 IP는 고정되지 않는다고 가정하고, 쿠팡 호출 코드를 별도 워커(고정 IP 서버)에서도
  실행할 수 있게 `lib/coupang`과 `lib/sync`를 UI와 분리한다.

## 확인이 필요한 사항 (추측 금지 목록)
- 판매자 API 공식 문서 위치 (`developers.coupang.com` vs Wing Open API 문서)
- HMAC 서명 형식, 고정 IP 등록 요건, 요청 제한, 페이지네이션, 주문 상태 코드의 의미
- Vercel Cron 요금제별 실행 빈도 제한
