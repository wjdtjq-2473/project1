/** Flattens Next.js searchParams (string | string[] | undefined) to the first string value. */
export function firstValues(sp: Record<string, string | string[] | undefined>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(sp)) out[k] = Array.isArray(v) ? v[0] : v;
  return out;
}

export function buildQuery(params: Record<string, string | number | undefined>): string {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "" && v !== "all" && !(k === "page" && v === 1)) usp.set(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : "";
}
