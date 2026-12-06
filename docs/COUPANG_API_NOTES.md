# 쿠팡 Open API 확인 결과표 (PHASE 7 · 1단계)

확인일: 2026-12-06 · 출처: 쿠팡 공식 Developer Center (`developers.coupang.com`, 옛 주소 `developers.coupangcorp.com`에서 넘어감)

표시 규칙: ✅ 공식 문서에서 확인 · ⚠️ 문서에 없거나 애매함 (추측 금지, 실제 키로 확인 필요)

## 1. 인증 (HMAC) — ✅
출처: https://developers.coupang.com/ko/getting-started/creating-hmac-signature
- 모든 요청의 `Authorization` 헤더에 HMAC 서명을 넣는다.
  > "모든 request header 'Authorization'에 생성한 HMAC signature를 함께 보내주셔야 합니다."
- 공식 Python/PHP 예제 기준:
  - 시각: GMT+0, 형식 `yyMMdd'T'HHmmss'Z'` (예제: `time.strftime('%y%m%d')+'T'+time.strftime('%H%M%S')+'Z'`)
  - 메시지: `datetime + method + path + query` (구분자 없음, `?` 없음)
  - 서명: HMAC-SHA256(secretKey, message) → 16진수(hex)
  - 헤더: `CEA algorithm=HmacSHA256, access-key={accessKey}, signed-date={datetime}, signature={signature}`
- 호스트: `https://api-gateway.coupang.com` (예제의 `HOST = "api-gateway.coupang.com"`)
- ⚠️ 공식 "정답 예시값"(테스트 벡터)은 없음 → 공식 예제와 똑같은 계산인지로만 테스트 가능.
- 추가 헤더 (타임아웃 FAQ 예제): `X-Requested-By: {vendorId}`, 큰 응답은 `X-EXTENDED-TIMEOUT: 90000`
  출처: https://developers.coupang.com/ko/faq/timeout-errors-occur

## 2. API 키 · IP 등록 — ✅ (가장 중요)
출처: https://developers.coupang.com/ko/getting-started/issue-open-api-keynew
- 키 발급 조건: WING 판매자 등록 + 사업자 인증 필요.
  > "사업자 인증을 하지 않은 일반회원에게는 API Key 발급이 지원되지 않습니다."
- **테스트 환경 없음.**
  > "현재 별도의 테스트 환경이 제공되지 않으니 이점 양해 부탁드립니다."
- 발급 방식 2가지:
  - **자체개발(직접입력)**: 판매자가 업체명·URL·**IP 주소(최대 10개)**를 직접 입력.
  - **연동업체 선택**: 쿠팡 "연동업체 리스트"에 있는 서비스 1개를 판매자가 고름 (2개 이상 불가).
- 연동업체(StockPilot 같은 서비스)가 되려면 설문 폼으로 신청 → 쿠팡 검토 후 리스트에 추가.
  출처: https://developers.coupang.com/ko/faq/how-do-i-register-on-the-integrator-list
- 연동업체의 접속 IP 변경: 설문 폼에 **최대 20개**까지 입력하면 검토 후 변경.
  출처: https://developers.coupang.com/ko/faq/i-am-an-integrator-business-operator-the-ip-address-to-access-coupang-has-change
- IP가 맞지 않으면 `403 [FORBIDDEN] Not allowed IP`. 정보 수정 후 반영까지 최대 30분.
  출처: https://developers.coupang.com/ko/faq/when-calling-the-api-a-403-forbidden-not-allowed-ip-error-occurs
- **키 유효기간 180일.** 만료 14일 전부터 재발급 가능, 만료되면 인증 불가.
- 결론: **등록된 고정 IP에서만 호출 가능.** Vercel 서버리스는 고정 IP를 보장하지 않으므로 그대로는 쓸 수 없음.

## 3. 주문(발주서) 목록 — ✅
출처: https://developers.coupang.com/ko/api/shipments/po-list-query-paging-by-day?market=KR
- `GET /v2/providers/openapi/apis/api/v5/vendors/{vendorId}/ordersheets`
- 필수: `createdAtFrom`, `createdAtTo` (`yyyy-mm-dd%2B09:00`, **최대 31일**), `status` (**필수, 1개씩**)
- 상태값 (공식 표):
  | 값 | 뜻 |
  |---|---|
  | ACCEPT | 결제완료 |
  | INSTRUCT | 상품준비중 |
  | DEPARTURE | 배송지시 |
  | DELIVERING | 배송중 |
  | FINAL_DELIVERY | 배송완료 |
  | NONE_TRACKING | 업체 직접 배송(추적불가) |
  → 상태마다 따로 호출해야 함 (기간 1번에 최대 6번 호출 + 페이지).
- 페이지: `maxPerPage` (기본·최대 50), 응답의 `nextToken`으로 다음 페이지.
- 줄 정보: `orderId`, `orderedAt`, `orderItems[].vendorItemId`, `shippingCount`(주문 수량),
  `cancelCount`(취소 확정 수량), `holdCountForCancel`(환불 대기 수량).
  > "발주 가능 수량 = shippingCount - (holdCountForCancel + cancelCount)"
  → **부분 취소를 수량으로 계산할 수 있음.**
- > "반품완료건은 발주서 목록에서 조회 불가하기에 '반품 /취소 요청 목록 조회' API를 이용해주시기 바랍니다."
- 응답에 주문자·수취인 이름/전화/주소가 들어 있음 → **필요한 필드만 읽고 개인정보는 저장하지 않음.**
- ⚠️ 한 주문 안에서 줄을 구분하는 확실한 키(orderId + vendorItemId? + shipmentBoxId?)는 실제 응답으로 확인 필요.

## 4. 반품 / 취소 요청 목록 — ✅
출처: https://developers.coupang.com/ko/api/returns/return-cancellation-request-list-query?market=KR
- `GET /v2/providers/openapi/apis/api/v6/vendors/{vendorId}/returnRequests`
- `searchType`(필수), `createdAtFrom/To`(최대 31일, 짧게 권장), `status`: RU 출고중지요청 · UC 반품접수 · CC 반품완료 · PR 쿠팡확인요청
- 결제완료 단계 취소는 `cancelType=CANCEL` (이때 `status` 빼야 함).
- `returnItems[].vendorItemId`, `cancelCount`, `purchaseCount` — 반품은 vendorItemId 단위로 접수됨.

## 5. 상품 목록 — ✅
- 목록: `GET /v2/providers/seller_api/apis/api/v1/marketplace/seller-products?vendorId=...`
  (`maxPerPage` 기본 10, 최대 100, 응답 `nextToken`, 없으면 빈 문자열). 목록에는 vendorItemId가 없음.
  출처: https://developers.coupang.com/ko/api/products/product-list-paging-query?market=KR
- 상세: `GET /v2/providers/seller_api/apis/api/v1/marketplace/seller-products/{sellerProductId}`
  → `data.items[].vendorItemId`, `itemName` (옵션 정보는 여기서).
  출처: https://developers.coupang.com/ko/api/products/querying-product?market=KR
- 용어: vendorItemId = 옵션 ID, "변경되지 않으며 … key로 사용 됨" → 현재 설계(옵션 ID로만 연결)와 일치.
  출처: https://developers.coupang.com/ko/getting-started/coupang-open-api

## 6. 호출 제한 — ⚠️ 숫자 없음
출처: https://developers.coupang.com/ko/faq/what-should-i-do-when-a-429-error-is-returned
- 너무 많이 호출하면 429. 임계치(약 90%)에 가까우면 `X-CAG-Warnings` 헤더로 알려 줌.
- 하루 Query 개수 제한은 "특별한 제한은 없습니다".
- 초당/분당 정확한 숫자는 문서에 없음 → 순서대로 천천히 호출 + 429면 간격을 늘려 재시도.

## 7. 절대 호출하지 않을 API (재고·가격·판매상태·주문 처리 변경)
목록 출처: https://developers.coupang.com/ko/api
- 상품: 옵션별 수량 변경, 옵션별 가격 변경, 판매 중지/재개, 상품 수정/삭제/생성, 할인 기준가 변경
- 주문: 상품준비중 처리, 송장 업로드/업데이트, 출고중지완료, 이미출고, 주문 상품 취소, 장기미배송 배송완료
- 반품/교환: 승인, 입고 확인, 회수 송장 등록, 교환 거부
→ StockPilot 코드는 **GET 요청만** 허용하는 안전장치를 둔다.

## 구현 상태 (PHASE 7)
- 위 ✅ 항목으로 `lib/coupang/{signing,http,json,live}.ts`를 구현. 공식 응답 예시는 `tests/fixtures/coupang/`에 그대로 저장해 테스트에 사용.
- 상품 상세 공식 예시는 마지막 `}` 하나가 빠져 있어 그 한 글자만 보충함.
- 문서에 숫자가 없는 부분의 선택: 반품 목록은 7일 창(공식 예시 기간), 요청 실패 시 최대 3번 재시도.
- ⚠️ 반품 목록 `createdAtFrom/To`의 시간대는 문서에 없음 → 한국 시간으로 보냄 (실제 확인 필요).
- ⚠️ 쿼리의 ":"를 인코딩하지 않음 (발주서 문서 예시 `2025-07-15%2B09:00`을 따름).

## 남은 확인 사항 (실제 판매자 키가 있어야 확인 가능)
- 실제 응답 JSON에서 줄 구분 키, 숫자 필드의 실제 타입
- 연동업체 방식에서 판매자별 키를 어떻게 받는지 (판매자가 키를 직접 입력해 주는지 등)
- 호출 제한의 실제 수치
