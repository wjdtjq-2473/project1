# Supabase 설정 가이드 (초보자용)

Supabase는 **데이터베이스 + 회원 로그인**을 한 번에 제공하는 서비스입니다.
StockPilot의 모든 고객 데이터가 여기에 저장됩니다. 무료 요금제로 시작할 수 있습니다.

> 화면의 메뉴 이름은 Supabase 업데이트에 따라 조금 다를 수 있습니다. 비슷한 이름을 찾아 주세요.

## 1단계. 프로젝트 만들기
1. https://supabase.com 에 접속해 **Start your project**를 누르고 GitHub 계정이나 이메일로 가입합니다.
2. **New project**를 누릅니다.
3. 다음과 같이 입력합니다.
   - Project name: `stockpilot`
   - Database Password: **Generate a password**로 강력한 비밀번호를 만들고, 비밀번호 관리자 같은 안전한 곳에 저장합니다.
   - Region: **Northeast Asia (Seoul)**. 한국 고객에게 가장 빠릅니다.
4. **Create new project**를 누르고 1~2분 기다립니다.

## 2단계. 데이터베이스 테이블 만들기
1. 왼쪽 메뉴에서 **SQL Editor**를 엽니다.
2. **New query**를 누릅니다.
3. 저장소의 `supabase/migrations/20261205000001_init.sql` 파일 내용을 **전부** 복사해서 붙여넣습니다.
4. **Run**을 누릅니다. "Success"가 나오면 성공입니다.
5. 왼쪽 **Table Editor**에서 `products`, `orders` 같은 테이블이 생겼는지 확인합니다.

> ⚠️ `supabase/tests/supabase-stub.sql`은 테스트 전용 파일입니다. 실제 Supabase에서는 **절대 실행하지 마세요.**

## 3단계. 로그인 설정
**Authentication** 메뉴에서 설정합니다.

1. **URL Configuration**
   - Site URL: `http://localhost:3000` (배포 후에는 실제 주소로 바꿉니다)
   - Redirect URLs에 `http://localhost:3000/auth/confirm`을 추가합니다.
2. **비밀번호 정책** (Providers → Email 또는 Auth Settings)
   - Minimum password length: `8`
3. **이메일 템플릿**: **지금은 건너뜁니다.**
   - Supabase 기본 메일 발송을 쓰는 동안에는 템플릿 수정이 막혀 있습니다
     ("Set up custom SMTP to edit the source").
   - 기본 템플릿으로도 앱이 동작합니다. 단, **가입한 브라우저에서** 메일 링크를 열어야 합니다.
   - PHASE 8(배포)에서 Custom SMTP와 도메인을 연결한 뒤 아래처럼 바꿉니다
     (다른 기기에서 메일을 열어도 인증되도록).
     - Confirm signup 링크: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/dashboard`
     - Reset password 링크: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`

> 참고: Supabase 기본 메일 발송은 **시간당 발송 수가 매우 적습니다.** 테스트에는 충분하지만,
> 실제 고객을 받기 전에는 **Custom SMTP**(예: Resend, AWS SES)를 꼭 연결해야 합니다.

## 4단계. 키 복사하기
**Project Settings → API Keys**(또는 Data API)에서 다음 두 값을 복사합니다.
- **Project URL**: `https://xxxx.supabase.co`
- **Publishable key**: `sb_publishable_...`로 시작하는 키

> 🔒 **Secret key**(`sb_secret_...`)는 지금 단계에서는 필요 없습니다. 이 키는 관리자 열쇠라서
> 채팅, 깃허브, 스크린샷 어디에도 올리면 안 됩니다.

## 5단계. 내 컴퓨터에서 실행하기
1. 프로젝트 폴더에서 `.env.example`을 복사해 `.env.local` 파일을 만듭니다.
2. 4단계에서 복사한 값을 붙여넣습니다.
3. 터미널에서 다음 명령을 실행합니다.
   ```bash
   npm install
   npm run dev
   ```
4. 브라우저에서 http://localhost:3000 을 엽니다.

## 6단계. 직접 확인해 보기
- [ ] 회원가입 → 인증 메일 수신 → 링크 클릭 → 대시보드 이동
- [ ] 로그아웃 → 다시 로그인
- [ ] 설정에서 사업자명 저장
- [ ] 비밀번호 찾기 → 메일 링크 → 새 비밀번호 설정
- [ ] 로그아웃 상태에서 `/dashboard` 접속 시 로그인 화면으로 이동

## 업데이트할 때: 새 마이그레이션 실행하기
개발 단계가 진행되면 `supabase/migrations/` 폴더에 새 SQL 파일이 추가됩니다.
**이미 실행한 파일은 다시 실행하지 말고, 새 파일만 이름 순서대로** SQL Editor에서 실행하세요.

| 파일 | 추가된 단계 | 실행 여부 |
|---|---|---|
| `20261205000001_init.sql` | PHASE 2 | ✅ 실행함 |
| `20261206000001_products_phase3.sql` | PHASE 3 (상품 관리) | ✅ 실행함 |
| `20261207000001_service_role_grants.sql` | PHASE 4 (서버 권한 추가) | ✅ 실행함 |
| `20261208000001_orders_phase5.sql` | PHASE 5 (주문 → 재고) | ✅ 실행함 |
| `20261209000001_phase6_plans_cleanup_autosync.sql` | PHASE 6 (요금제 · 테스트 데이터 정리 · 자동 동기화) | ✅ 실행함 |
| `20261210000001_phase7_partial_cancel_key_expiry.sql` | PHASE 7 (부분 취소 · API 키 만료일) | ✅ 실행함 |
| `20261211000001_phase7_5_stock_alert_email.sql` | PHASE 7.5 (재고 부족 이메일 알림) | ✅ 실행함 |
| `20261212000001_phase8_subscription_billing.sql` | PHASE 8-2 (구독 결제 · 테스트 모드) | ✅ 실행함 |
| `20261213000001_phase8_3_trial_without_card_sale_price.sql` | PHASE 8-3 (카드 없이 체험 시작 · 판매가) | ✅ 실행함 |
| `20261214000001_phase9_sales_spike_alert.sql` | PHASE 9 (판매 급증 알림) | ⏳ 아직 |

> PHASE 9 마이그레이션은 알림 설정에 '판매 급증'(기본 켜짐)을 더하고, 급증 알림을 한 번만 보내기 위한 표(`sales_spike_state`)와
> 서버 전용 함수(`mark_sales_spikes`)를 만듭니다. 실행하기 전에는 설정 화면과 알림이 오류를 냅니다.

> PHASE 8-3 마이그레이션은 가입하면 바로 30일 체험을 시작하게 바꾸고(카드 없음), 카드 등록 단계에서 멈춰 있던
> 계정(`incomplete`)은 실행한 날부터 30일 체험으로 바꿉니다. 상품에 `sale_price`(판매가, 선택) 칸을 더합니다.

> PHASE 6 마이그레이션은 요금제를 Basic(9,900원/50개) · Pro(19,900원/무제한)로 바꿉니다.
> 기존 Free/Starter 사용자는 Basic으로 옮겨지고, Free/Starter 요금제는 삭제됩니다.

> PHASE 4는 위 마이그레이션과 아래 "서버 전용 키 넣기"가 모두 필요합니다.
> 키 점검: `node scripts/check-server-keys.mjs` (키 값은 출력하지 않음)

> 코드를 받은 뒤(`git pull`) 앱이 "재고 상태" 관련 오류를 내면 이 파일을 아직 실행하지 않은 것입니다.

## PHASE 4: 서버 전용 키 넣기 (쿠팡 연동용)
쿠팡 연동은 서버만 쓰는 키 2개가 필요합니다. **두 키 모두 `.env.local`에만 넣고, 채팅·스크린샷·깃허브에는 절대 올리지 마세요.**

1. **SUPABASE_SECRET_KEY**: Supabase → Project Settings → API Keys → **Secret keys**의 `sb_secret_...` 값
   (Reveal을 눌러 복사). 이 키는 모든 보안 규칙을 통과하는 관리자 키라서 서버 코드에서만 씁니다.
2. **CREDENTIALS_ENCRYPTION_KEY**: 쿠팡 키를 암호화하는 열쇠입니다. 명령 프롬프트(cmd)에서 아래를 실행해 나온 값을 씁니다.
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
   이 값을 바꾸거나 잃어버리면 저장된 쿠팡 키를 읽을 수 없어서, 쿠팡 키를 다시 입력해야 합니다.
3. **COUPANG_MODE=mock** (테스트 데이터 모드)

`.env.local`을 저장한 뒤에는 `npm run dev`를 **껐다가 다시 켜야** 적용됩니다 (Ctrl + C → `npm run dev`).
