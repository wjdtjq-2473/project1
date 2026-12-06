# StockPilot

쿠팡 판매자를 위한 재고 관리 · 발주 추천 SaaS (개발 중)

> 현재 상태: **PHASE 6 (발주 추천 · CSV · 자동 동기화 준비 · 테스트 데이터 정리 — 테스트(Mock) 모드)** 완료.
> 실제 쿠팡 API 연동(PHASE 7), 결제와 자동 실행 스케줄러 연결(PHASE 8)은 아직 제공되지 않습니다.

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
