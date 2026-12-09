import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { SessionNav } from "@/components/auth/session-nav";
import { Logo } from "@/components/logo";
import { PrintButton } from "@/components/guide/print-button";

export const metadata: Metadata = {
  title: "사용 가이드",
  description: "컴퓨터를 잘 몰라도 따라 할 수 있는 StockPilot 사용 설명서",
};

/*
 * Public user guide for sellers who are not used to computers.
 * Screenshots in /public/guide come from the app in test (Mock) mode and are
 * made by scripts/e2e/phase8_3.e2e.cjs (see docs/GUIDE.md).
 * Coupang facts here are only the ones verified in docs/COUPANG_API_NOTES.md;
 * menu paths inside WING are not written down because we could not verify them.
 */

const CHAPTERS = [
  { id: "before", title: "시작하기 전에" },
  { id: "signup", title: "1. 가입하기" },
  { id: "coupang-key", title: "2. 쿠팡 API 키 받기" },
  { id: "connect", title: "3. 쿠팡 연결하기" },
  { id: "create", title: "4. 상품 한 번에 만들기" },
  { id: "risk", title: "5. 품절 위험 확인하기" },
  { id: "reorder", title: "6. 발주 추천 읽는 법" },
  { id: "price", title: "7. 판매가 넣기" },
  { id: "stock", title: "8. 재고 맞추기" },
  { id: "alerts", title: "9. 알림 받기" },
  { id: "billing", title: "10. 구독·결제·해지" },
  { id: "faq", title: "자주 묻는 질문" },
  { id: "words", title: "용어 풀이" },
];

function Chapter({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="guide-chapter scroll-mt-6 border-t border-navy-100 pt-8">
      <h2 className="text-2xl font-bold text-navy-900">{title}</h2>
      <div className="mt-4 space-y-4 text-[17px] leading-8 text-navy-800">{children}</div>
    </section>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="list-decimal space-y-2 pl-6 marker:font-bold marker:text-brand-600">{children}</ol>;
}

function Shot({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className="guide-shot overflow-hidden rounded-xl border border-navy-100 bg-navy-50">
      <Image src={`/guide/${src}`} alt={alt} width={1280} height={800} className="h-auto w-full" />
      <figcaption className="border-t border-navy-100 bg-white px-4 py-2 text-sm text-navy-500">{caption}</figcaption>
    </figure>
  );
}

function Tip({ tone = "info", children }: { tone?: "info" | "warn"; children: ReactNode }) {
  const cls = tone === "warn" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-brand-500/30 bg-brand-50 text-navy-800";
  return <div className={`rounded-lg border px-4 py-3 text-base ${cls}`}>{children}</div>;
}

const Btn = ({ children }: { children: ReactNode }) => (
  <span className="mx-0.5 inline-block rounded-md border border-navy-200 bg-white px-2 py-0.5 text-[15px] font-semibold text-navy-900">{children}</span>
);

export default function GuidePage() {
  return (
    <div className="guide-page bg-white">
      <header className="guide-noprint border-b border-navy-100">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <Link href="/">
            <Logo />
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <PrintButton />
            <SessionNav />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10">
        <p className="text-sm font-semibold text-brand-600">StockPilot 사용 가이드</p>
        <h1 className="mt-2 text-3xl font-bold leading-tight text-navy-900 sm:text-4xl">처음이어도 괜찮아요. 하나씩 따라 해 보세요.</h1>
        <p className="mt-4 text-lg leading-8 text-navy-700">
          이 가이드는 컴퓨터가 익숙하지 않은 분도 따라 할 수 있게 그림과 함께 한 단계씩 설명합니다. 오른쪽 위 <Btn>인쇄하기</Btn>를 누르면 종이로 뽑거나
          PDF로 저장할 수 있어요.
        </p>
        <Tip tone="warn">
          그림은 <strong>테스트(Mock) 모드</strong> 화면입니다. 그림 속 상품과 숫자는 연습용 가짜 데이터예요. 실제 화면은 내 상품으로 보입니다.
        </Tip>

        <nav aria-label="목차" className="guide-toc my-8 rounded-xl border border-navy-100 bg-navy-50 p-5">
          <p className="font-bold text-navy-900">목차</p>
          <ol className="mt-2 grid gap-1 text-base sm:grid-cols-2">
            {CHAPTERS.map((c) => (
              <li key={c.id}>
                <a href={`#${c.id}`} className="text-brand-700 hover:underline">
                  {c.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="space-y-10">
          <Chapter id="before" title="시작하기 전에">
            <p>StockPilot은 쿠팡 주문을 읽어 와서 이렇게 알려 주는 도구예요.</p>
            <ul className="list-disc space-y-1 pl-6">
              <li>
                <strong>곧 품절될 상품</strong>이 무엇인지
              </li>
              <li>
                <strong>얼마나 주문</strong>하면 되는지
              </li>
              <li>
                품절되면 <strong>대략 얼마를 놓치는지</strong>
              </li>
            </ul>
            <p>준비물은 세 가지예요.</p>
            <Steps>
              <li>컴퓨터 또는 휴대폰, 그리고 인터넷</li>
              <li>쿠팡 판매자 계정 (쿠팡 WING에 로그인할 수 있는 계정)</li>
              <li>
                <strong>사업자 인증</strong>을 마친 상태 — 쿠팡은 사업자 인증을 하지 않은 회원에게 API 키를 주지 않아요.
              </li>
            </Steps>
            <Tip>StockPilot은 쿠팡의 재고·가격·주문을 절대 바꾸지 않습니다. 읽기만 해요. 안심하고 써 보세요.</Tip>
          </Chapter>

          <Chapter id="signup" title="1. 가입하기">
            <Steps>
              <li>
                첫 화면에서 <Btn>30일 무료로 시작하기</Btn>를 누릅니다.
              </li>
              <li>이메일, 상호(가게 이름), 비밀번호를 적습니다. 비밀번호는 8자 이상, 영문과 숫자를 섞어 주세요.</li>
              <li>
                약관에 동의하고 <Btn>무료로 가입하기</Btn>를 누르면 끝! 바로 대시보드(첫 화면)로 들어갑니다.
              </li>
            </Steps>
            <Shot src="g-01-signup.png" alt="회원가입 화면" caption="회원가입 화면. '30일 무료 · 카드 없이 시작 · 언제든 해지'" />
            <Tip>
              <strong>카드는 지금 필요 없어요.</strong> 30일 동안 무료로 모든 기능을 쓸 수 있고, 체험이 끝나기 7일 전에 알려 드려요. 그때 카드를 등록하고
              동의해야만 결제됩니다.
            </Tip>
            <Shot src="g-02-dashboard-start.png" alt="가입 직후 대시보드" caption="가입 직후 대시보드. 위쪽 '시작하기' 4단계를 차례로 하면 됩니다." />
          </Chapter>

          <Chapter id="coupang-key" title="2. 쿠팡 API 키 받기">
            <p>
              StockPilot이 내 쿠팡 주문을 읽으려면 쿠팡이 주는 <strong>API 키</strong>가 필요해요. API 키는 &ldquo;이 프로그램이 내 정보를 읽어도
              된다&rdquo;는 출입증 같은 거예요. 키는 쿠팡 판매자 화면(WING)에서 받습니다.
            </p>
            <Steps>
              <li>쿠팡 WING에 로그인합니다.</li>
              <li>
                쿠팡의 공식 안내를 따라 <strong>OPEN API 키</strong>를 발급받습니다. 메뉴 위치는 쿠팡이 바꿀 수 있어서, 공식 안내 페이지를 함께 보시는 게 가장
                정확해요:{" "}
                <a href="https://developers.coupang.com/ko/getting-started/issue-open-api-keynew" className="break-all text-brand-700 underline" target="_blank" rel="noreferrer">
                  쿠팡 OPEN API 키 발급 안내
                </a>
              </li>
              <li>
                발급되면 세 가지 값을 메모해 둡니다: <strong>업체 코드(Vendor ID)</strong>, <strong>Access Key</strong>, <strong>Secret Key</strong>.
              </li>
            </Steps>
            <Tip tone="warn">
              <ul className="list-disc space-y-1 pl-5">
                <li>Secret Key는 비밀번호와 같아요. 카톡·문자·게시판에 절대 올리지 마세요.</li>
                <li>쿠팡 API 키는 <strong>180일</strong>마다 만료돼요. 만료 14일 전부터 다시 받을 수 있어요. StockPilot이 만료일이 다가오면 알려 드려요.</li>
                <li>
                  쿠팡은 <strong>등록된 IP(인터넷 주소)에서 온 요청만</strong> 받아요. 실제 쿠팡 연결은 지금 검증 중(베타)이라, 테스트 모드로 먼저 연습해 보세요.
                </li>
              </ul>
            </Tip>
          </Chapter>

          <Chapter id="connect" title="3. 쿠팡 연결하기">
            <Steps>
              <li>
                왼쪽 메뉴에서 <Btn>쿠팡 연동</Btn>을 누릅니다.
              </li>
              <li>업체 코드, Access Key, Secret Key를 칸에 붙여 넣습니다.</li>
              <li>
                <Btn>연결하기</Btn>를 누릅니다.
              </li>
              <li>
                연결되면 StockPilot이 <strong>쿠팡 상품과 최근 30일 주문을 자동으로 불러와요.</strong> 잠시 기다리면 다음 화면(상품 만들기)으로 넘어갑니다.
              </li>
            </Steps>
            <Shot src="g-03-connect.png" alt="쿠팡 연동 화면" caption="쿠팡 연동 화면. 키는 암호화해서 보관하고, 화면에 다시 보여 주지 않아요." />
            <Tip>연결이 안 되면 키를 다시 복사해 붙여 넣어 보세요. 앞뒤에 빈칸이 들어가는 경우가 많아요.</Tip>
          </Chapter>

          <Chapter id="create" title="4. 상품 한 번에 만들기">
            <p>쿠팡에서 불러온 옵션(색상·사이즈 등)마다 StockPilot 상품을 하나씩 만드는 단계예요. 어렵지 않아요.</p>
            <Steps>
              <li>
                각 줄의 <strong>지금 재고</strong> 칸에 창고에 실제로 있는 개수를 적습니다. (꼭 적어야 해요)
              </li>
              <li>
                <strong>판매가</strong>를 적으면 &ldquo;품절로 놓칠 수 있는 금액&rdquo;을 알려 드려요. 모르면 비워 두고 나중에 적어도 돼요.
              </li>
              <li>만들고 싶지 않은 옵션은 왼쪽 체크를 끕니다.</li>
              <li>
                <Btn>고른 N개 상품 만들기</Btn>를 누르면 끝!
              </li>
            </Steps>
            <Shot src="g-04-bulk.png" alt="상품 한 번에 만들기 화면" caption="옵션마다 '지금 재고'만 적으면 됩니다." />
            <Tip>
              상품은 쿠팡의 <strong>옵션 ID</strong>로 정확하게 연결돼요. 이름이 비슷하다고 아무렇게나 묶지 않아요. 만든 다음부터 들어오는 주문은 재고에서 자동으로
              빠집니다.
            </Tip>
          </Chapter>

          <Chapter id="risk" title="5. 품절 위험 확인하기">
            <p>
              대시보드 위쪽 빨간 상자에 <strong>&ldquo;품절 위험 상품 N개&rdquo;</strong>가 보여요. 지금 주문해도 물건이 오기 전에 다 팔려 버릴 상품들이에요.
            </p>
            <Shot src="g-05-dashboard-risk.png" alt="품절 위험 카드" caption="품절 위험 상품 수와, 놓칠 수 있는 매출(대략)." />
            <p>
              <Btn>무엇을 얼마나 주문할지 보기</Btn>를 누르면 발주 추천 화면으로 갑니다.
            </p>
            <h3 className="pt-2 text-xl font-bold text-navy-900">판매가 갑자기 늘었을 때: 주황색 &ldquo;판매 급증&rdquo; 상자</h3>
            <p>
              최근 3일 동안 평소보다 <strong>2배 이상</strong> 팔린 상품이 있으면, 대시보드에 주황색 <strong>&ldquo;판매 급증 N개&rdquo;</strong> 상자가 나타나요. 재고·발주
              화면에서도 상품 옆에 <strong>급증</strong> 표시가 붙어요.
            </p>
            <Shot src="g-11-spike.png" alt="판매 급증 카드" caption="평소 하루 몇 개 팔렸는지, 최근엔 몇 개인지, 지금 속도면 며칠 후 품절되는지 보여 줘요." />
            <Tip>
              예를 들어 평소 하루 2개 팔리던 상품이 최근 3일 동안 15개(하루 5개) 팔리면 2.5배예요. 재고가 30개라면 평소 속도로는 15일 버티지만, 지금 속도로는 6일이면
              동나요. 너무 적게 팔린 경우(3일 동안 5개 미만)는 알리지 않아요.
            </Tip>
            <p>
              추천 발주량은 그대로 <strong>최근 30일 평균</strong>으로 계산해요. 행사나 방송처럼 잠깐 늘어난 것일 수도 있으니, 판매 상황을 보고 발주량을 정해 주세요.
            </p>
          </Chapter>

          <Chapter id="reorder" title="6. 발주 추천 읽는 법">
            <Shot src="g-06-reorder.png" alt="발주 추천 화면" caption="급한 상품이 맨 위에 와요." />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-base">
                <tbody className="[&_td]:border [&_td]:border-navy-100 [&_td]:px-3 [&_td]:py-2 [&_td:first-child]:w-40 [&_td:first-child]:font-semibold">
                  <tr>
                    <td>하루 평균</td>
                    <td>최근 30일 동안 하루에 평균 몇 개 팔렸는지</td>
                  </tr>
                  <tr>
                    <td>품절까지</td>
                    <td>지금 재고로 며칠 더 팔 수 있는지</td>
                  </tr>
                  <tr>
                    <td>리드타임</td>
                    <td>공급처에 주문하고 물건이 도착하기까지 걸리는 날짜</td>
                  </tr>
                  <tr>
                    <td>추천 발주량</td>
                    <td>지금 주문하면 좋은 개수 (도착까지 + 7일 더 팔 만큼)</td>
                  </tr>
                  <tr>
                    <td>놓칠 수 있는 매출</td>
                    <td>오늘 주문해도 도착 전까지 재고가 모자라 못 파는 양 × 판매가 (대략)</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <Tip>
              <Btn>CSV 내려받기</Btn>를 누르면 엑셀에서 열 수 있는 파일로 받아요. 공급처에 보낼 때 편해요. 추천은 참고용이니 행사·계절은 직접 감안해 주세요.
            </Tip>
          </Chapter>

          <Chapter id="price" title="7. 판매가 넣기">
            <Steps>
              <li>
                왼쪽 메뉴 <Btn>상품 관리</Btn>에서 상품 이름을 누릅니다.
              </li>
              <li>
                <Btn>수정</Btn>을 누르고 <strong>판매가</strong>(원)를 적습니다. 매입 단가까지 적으면 놓칠 수 있는 이익도 계산돼요.
              </li>
              <li>
                <Btn>변경 내용 저장</Btn>을 누릅니다.
              </li>
            </Steps>
            <Shot src="g-07-product-edit.png" alt="상품 수정 화면" caption="판매가와 매입 단가는 선택 사항이에요. 쿠팡 가격은 바뀌지 않아요." />
          </Chapter>

          <Chapter id="stock" title="8. 재고 맞추기">
            <p>물건이 새로 들어왔거나, 창고에서 직접 세어 본 숫자가 다를 때 고쳐요.</p>
            <Steps>
              <li>상품 화면 아래쪽 &lsquo;재고 조정&rsquo;으로 갑니다.</li>
              <li>
                입고되었으면 <strong>수량 더하기/빼기</strong>를 고르고 <code>10</code>처럼, 파손이면 <code>-2</code>처럼 적어요.
              </li>
              <li>
                직접 센 숫자로 맞추려면 <strong>실사 재고로 맞추기</strong>를 고르고 센 숫자를 적어요.
              </li>
              <li>
                <Btn>재고 조정</Btn>을 누릅니다. 언제 무엇을 바꿨는지 기록이 남아요.
              </li>
            </Steps>
            <Shot src="g-08-stock-adjust.png" alt="재고 조정" caption="재고 조정. 쿠팡 주문은 자동으로 빠지니, 입고·파손만 적으면 돼요." />
          </Chapter>

          <Chapter id="alerts" title="9. 알림 받기">
            <Steps>
              <li>
                왼쪽 메뉴 <Btn>설정</Btn>을 누릅니다.
              </li>
              <li>
                &lsquo;재고 알림 (이메일)&rsquo;에서 <strong>이메일 알림 받기</strong>를 켜고, 받을 알림(재고 부족·발주 필요·판매 급증)을 고릅니다.
              </li>
              <li>
                <Btn>알림 설정 저장</Btn>을 누릅니다.
              </li>
            </Steps>
            <Shot src="g-09-alerts.png" alt="알림 설정" caption="받을 이메일을 비워 두면 가입한 이메일로 보내요." />
          </Chapter>

          <Chapter id="billing" title="10. 구독·결제·해지">
            <ul className="list-disc space-y-2 pl-6">
              <li>가입하면 30일 무료 체험이 바로 시작돼요. 카드는 필요 없어요.</li>
              <li>
                체험이 끝나기 <strong>7일 전</strong>에 이메일과 화면으로 알려 드려요. 계속 쓰려면 <Btn>구독 및 결제</Btn>에서 카드를 등록하고{" "}
                <Btn>유료 전환에 동의</Btn>를 누르세요.
              </li>
              <li>
                <strong>아무것도 하지 않으면 결제되지 않아요.</strong> 체험이 끝나면 &lsquo;보기만 가능&rsquo; 상태가 되고, 데이터는 그대로 보관돼요.
              </li>
              <li>
                해지는 <Btn>구독 해지</Btn> 버튼 한 번이면 끝. 남은 기간은 그대로 쓸 수 있어요.
              </li>
            </ul>
            <Shot src="g-10-billing.png" alt="구독 및 결제 화면" caption="체험 종료일, 체험 후 금액, 카드, 해지 버튼이 한 화면에 있어요." />
          </Chapter>

          <Chapter id="faq" title="자주 묻는 질문">
            <dl className="space-y-4">
              {[
                ["쿠팡 재고가 바뀌나요?", "아니요. StockPilot은 쿠팡 정보를 읽기만 하고, 쿠팡의 재고·가격·주문은 절대 바꾸지 않아요."],
                ["키를 넣어도 안전한가요?", "키는 서버에서만 쓰고 암호화해서 보관해요. 화면에 다시 보여 주지 않고, 다른 고객은 볼 수 없어요."],
                ["'데이터 부족'은 뭐예요?", "판매 기록이 14일보다 짧거나 최근 30일 판매가 없으면, 추측하지 않고 '데이터 부족'으로 보여 드려요."],
                ["손해 금액이 안 보여요.", "상품에 판매가를 적어야 보여요. '7. 판매가 넣기'를 보세요. 판매 기록이 부족해도 계산하지 않아요."],
                ["주문이 재고에서 두 번 빠지지 않나요?", "같은 주문은 한 번만 반영돼요. 취소되면 다시 더해 줘요."],
                ["결제가 갑자기 되나요?", "아니요. 체험 끝나기 7일 전에 알려 드리고, 카드 등록과 동의를 하신 경우에만 결제돼요."],
              ].map(([q, a]) => (
                <div key={q} className="rounded-lg border border-navy-100 p-4">
                  <dt className="font-bold text-navy-900">Q. {q}</dt>
                  <dd className="mt-1">A. {a}</dd>
                </div>
              ))}
            </dl>
          </Chapter>

          <Chapter id="words" title="용어 풀이">
            <dl className="grid gap-3 sm:grid-cols-2">
              {[
                ["SKU", "내 상품을 구분하는 고유 코드. 쿠팡 옵션으로 만들면 'CP-옵션ID'로 자동으로 정해져요."],
                ["옵션", "같은 상품의 색상·사이즈 같은 종류. 쿠팡은 옵션마다 번호(옵션 ID)가 있어요."],
                ["안전 재고", "이만큼은 늘 남겨 두고 싶은 개수. 이 아래로 떨어지면 '재고 부족'이에요."],
                ["리드타임", "공급처에 주문하고 물건이 도착하기까지 걸리는 날짜."],
                ["발주", "공급처에 물건을 주문하는 것."],
                ["판매 급증", "최근 3일 판매가 평소의 2배 이상으로 늘어난 상태. 급증이 시작될 때 한 번 알려 드려요."],
                ["실사", "창고에서 직접 세어 보는 것."],
                ["API 키", "프로그램이 내 쿠팡 정보를 읽을 수 있게 해 주는 출입증. 180일마다 바꿔야 해요."],
                ["테스트(Mock) 모드", "진짜 쿠팡·진짜 결제 없이 연습용 데이터로 움직이는 모드."],
              ].map(([w, d]) => (
                <div key={w} className="rounded-lg bg-navy-50 p-3">
                  <dt className="font-bold text-navy-900">{w}</dt>
                  <dd className="text-base">{d}</dd>
                </div>
              ))}
            </dl>
          </Chapter>
        </div>

        <p className="guide-noprint mt-12 text-center">
          <Link href="/dashboard" className="rounded-lg bg-brand-600 px-6 py-3 text-lg font-semibold text-white hover:bg-brand-700">
            StockPilot 열기
          </Link>
        </p>
      </main>
    </div>
  );
}
