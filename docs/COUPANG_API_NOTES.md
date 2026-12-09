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

## 7. 로켓그로스 · 로켓배송 (2026-12-09 확인) — 설문에서 두 방식 판매자가 나와서 조사
출처: 쿠팡 개발자 센터 API 목록 https://developers.coupang.com/ko/api (Rocket Growth 그룹, 8개 엔드포인트)

### 로켓그로스 재고 — ✅
- 문서: "로켓창고 재고 API" https://developers.coupang.com/ko/api/rocket-growth/rg-inventory-api?market=KR
- `GET /v2/providers/rg_open_api/apis/api/v1/vendors/{vendorId}/rg/inventory/summaries`
  > "쿠팡의 국내 로켓 물류센터(Local Korean Rocket Warehouses)에 있는 상품의 재고 정보를 프로그램 연동을 통해 조회"
- Query: `vendorItemId`(선택, 주면 그 옵션만), `nextToken`(페이지).
- 응답(옵션마다): `vendorItemId`, `externalSkuId`, `inventoryDetails.totalOrderableQuantity`(주문 가능 수량),
  `salesCountMap.SALES_COUNT_LAST_THIRTY_DAYS`(최근 30일 판매 수량), `nextToken`.
- 제한: > "API 호출 빈도는 분당 50회 이하로 제한" (초과 시 429).
- 의미: 우리 계산에 필요한 두 값(현재 재고, 30일 판매량)을 쿠팡이 바로 줌 → 판매자가 재고를 손으로 적을 필요가 없음.

### 로켓그로스 주문 — ✅
- 목록: https://developers.coupang.com/ko/api/rocket-growth/rg-order-apilist-query?market=KR
  `GET /v2/providers/rg_open_api/apis/api/v1/vendors/{vendorId}/rg/orders`
  - Query: `paidDateFrom`, `paidDateTo` (`yyyymmdd`, > "최대 30일까지 조회 가능"), `nextToken`.
  - 응답: `orderId`, `paidAt`(타임스탬프), `orderItems[]`(`vendorItemId`, `productName`, `salesQuantity`, `unitSalesPrice`, `currency`).
  - > "Order API는 [출고일] 이후의 주문을 지원합니다. 이 인터페이스는 분당 50회 호출로 제한됩니다."
- 단건: `GET .../rg/order/{orderId}` (같은 그룹).
- 판매자배송의 발주서(ordersheets) API와 **다른 API**임.

### 로켓그로스 상품 — ✅ (목록만 확인)
- 상품 목록/조회는 기존 `seller_api` 경로(`/v2/providers/seller_api/apis/api/v1/marketplace/seller-products`)를 씀.

### ⚠️ 아직 모르는 것
- 인증: 같은 `api-gateway.coupang.com` 경로지만, 페이지에 "WING 키·HMAC 동일"이라는 문장은 없음 → 실제 키로 확인 필요.
- 고정 IP 요건이 로켓그로스 API에도 똑같이 적용되는지 (같은 게이트웨이라 그럴 가능성이 높지만 문서 문장 없음).
- `externalSkuId`가 판매자가 언제 정하는 값인지.

### 로켓배송(공급사) — ⚠️ 문서에 없음
- 개발자 센터 API 목록(상품·카테고리·브랜드·배송/주문·반품·교환·프로모션·물류·고객문의·정산·CGF·Rocket Growth)에
  로켓배송 공급사(서플라이어 허브) 발주 API는 **없음**. 다른 곳에 있는지는 확인하지 못함 → "없다"고 단정하지 않음.

### 참고 (언론 보도, 공식 문서 아님)
- 로켓그로스가 2027년부터 연간 계약제로 바뀌고 판매자·상품을 선별한다는 보도: https://byline.network/2026/11/26_2983717/
