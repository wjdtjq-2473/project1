/**
 * JSON.parse that keeps very large integers exact. Coupang IDs such as
 * shipmentBoxId can exceed Number.MAX_SAFE_INTEGER (the official sample has
 * 123456789012345680), which plain JSON.parse would silently round.
 * Integers with 16+ digits outside strings are turned into strings first.
 */
export function parseJsonKeepingBigInts(text: string): unknown {
  let out = "";
  let inString = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === "\\") {
        out += text[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (c === '"') inString = false;
      i += 1;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      i += 1;
      continue;
    }
    if (c === "-" || (c >= "0" && c <= "9")) {
      let j = i + 1;
      while (j < text.length && /[0-9.eE+\-]/.test(text[j])) j += 1;
      const num = text.slice(i, j);
      out += /^-?\d{16,}$/.test(num) ? `"${num}"` : num;
      i = j;
      continue;
    }
    out += c;
    i += 1;
  }
  return JSON.parse(out);
}

/** Id fields arrive as numbers or strings; StockPilot stores them as strings. */
export function idString(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  return null;
}

/** Non-negative integer count, or null if the field is missing / not a number. */
export function countValue(value: unknown): number | null {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : null;
}
