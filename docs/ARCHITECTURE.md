# StockPilot 아키텍처와 결정 사항

## 확정된 결정 (사용자 승인)
| 항목 | 결정 |
|---|---|
| 지원 범위 | 초기 버전은 **판매자배송 상품만** 지원. 로켓그로스는 추후 지원 |
| 상태 판정 | 데이터 부족 → 재고 부족 → 발주 필요 → 주의 → 정상 순서로 판정 (아래) |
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
| 데이터 부족 | 판매 기록 수집 기간 14일 미만 또는 최근 30일 판매 0건 |
| 재고 부족 | 현재 재고 ≤ 안전 재고 (0 이하 포함) |
| 발주 필요 | 현재 재고 ≤ 재발주 기준 |
| 주의 | 예상 소진일 ≤ 리드타임 + 7일 |
| 정상 | 그 외 |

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
```
이후 단계: `lib/coupang` (Provider: mock/live), `lib/inventory` (계산 순수 함수), `lib/sync`, `lib/crypto`.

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

## 배포와 고정 IP (설계 방향)
- 웹 앱: Vercel.
- 쿠팡 API 호출: 고정 IP가 필요할 가능성이 높음(PHASE 7에서 공식 문서로 확인).
  Vercel 서버리스의 IP는 고정되지 않는다고 가정하고, 쿠팡 호출 코드를 별도 워커(고정 IP 서버)에서도
  실행할 수 있게 `lib/coupang`과 `lib/sync`를 UI와 분리한다.

## 확인이 필요한 사항 (추측 금지 목록)
- 판매자 API 공식 문서 위치 (`developers.coupang.com` vs Wing Open API 문서)
- HMAC 서명 형식, 고정 IP 등록 요건, 요청 제한, 페이지네이션, 주문 상태 코드의 의미
- Vercel Cron 요금제별 실행 빈도 제한
