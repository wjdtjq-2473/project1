const nf = new Intl.NumberFormat("ko-KR");
const dtf = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export const formatNumber = (n: number | null | undefined) => (n === null || n === undefined ? "-" : nf.format(n));
export const formatKRW = (n: number | null | undefined) => (n === null || n === undefined ? "-" : `${nf.format(n)}원`);
export const formatDateTime = (iso: string | null | undefined) => (iso ? dtf.format(new Date(iso)) : "-");
