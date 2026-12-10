# StockPilot

쿠팡 판매자를 위한 재고 관리 · 발주 추천 SaaS

> ## ⏸ 개발 중단 (2026-12-10)
> 이 프로젝트는 **개발을 멈췄습니다.** 코드는 참고용으로 남겨 둡니다.
>
> **마지막 상태:** PHASE 9(판매 급증 알림)까지 완료. 테스트(Mock) 모드에서 모든 기능이 작동하고 자동 테스트가 통과합니다.
> 실제 쿠팡 계정 연결, 실제 결제, 배포는 하지 않았습니다.
>
> **멈춘 이유:**
> - 쿠팡 Open API는 판매자의 API 키와 **등록된 IP**가 있어야 쓸 수 있습니다. 시험용 판매자 계정을 구하기 어려웠습니다.
> - 판매자 설문(4명)에서 3명이 API 키를 맡기는 것을 걱정했습니다. 키를 맡기는 신뢰의 벽이 기능보다 먼저 풀려야 하는 문제였습니다.
> - 로켓배송(공급사)은 공식 Open API 목록에 없어, 고민이 가장 큰 판매자 유형은 자동 연결이 어렵습니다.
>
> **다시 시작한다면 볼 것:**
> - 실제 판매자 1명과 연결 시험: [docs/LIVE_TEST_GUIDE.md](docs/LIVE_TEST_GUIDE.md)
> - 쿠팡 API 조사 기록(로켓그로스 재고·주문 API 포함): [docs/COUPANG_API_NOTES.md](docs/COUPANG_API_NOTES.md)
> - 신뢰 문제: 쿠팡 '연동업체 리스트' 등록(고정 IP 서버 필요)

> (아래는 개발 당시 기록) 현재 상태: **PHASE 7 (실제 쿠팡 API 연동 준비 — 검증 전 베타)** 완료. 기본은 테스트(Mock) 모드입니다.
> 실제 연동은 공식 문서대로 만들었지만 실제 판매자 계정으로 확인하지 못해 `COUPANG_LIVE_BETA=true`일 때만 켜집니다.
> **PHASE 7.5 재고 부족 이메일 알림** 추가. 기본은 테스트 모드(실제 발송 없음, 앱 안 '보낸 메일함(테스트)'에 저장).
> **PHASE 8-2 구독 결제(테스트 모드)** 추가: 가입 시 카드 등록 → 30일 무료 체험 → 7일 전 안내·동의 → 월 자동 결제.
> 기본은 가상 결제(`PAYMENT_MODE=mock`, 키 불필요), 토스페이먼츠 **테스트 키**만 지원합니다. 실제 결제는 아직 만들지 않았습니다.
> 스케줄러 연결, 고정 IP 구성, 배포는 PHASE 8 다음 단계에서 진행합니다.

## 기술 스택
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (PostgreSQL, Auth) · Vitest

## 시작하기
1. Supabase 설정: [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md)
2. `.env.example` → `.env.local` 복사 후 값 입력
3. `npm install` → `npm run dev`

## 명령어
| 명령 | 설명 |
|---|---|
| `npm run dev` | 개발 서버 |
| `npm run build` | 배포용 빌드 |
| `npm run typecheck` | 타입 검사 |
| `npm run lint` | 코드 규칙 검사 |
| `npm test` | 전체 테스트 (DB 테스트는 `TEST_DATABASE_ADMIN_URL`이 있을 때만 실행) |

## 문서
- [아키텍처와 결정 사항](docs/ARCHITECTURE.md)
- [실제 쿠팡 연결 시험 안내서](docs/LIVE_TEST_GUIDE.md)
- 사용 가이드(판매자용): 앱의 `/guide` 화면 (그림 다시 만들기: `node scripts/e2e/phase8_3.e2e.cjs <임시폴더> public/guide`)
