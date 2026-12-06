/**
 * CSV for spreadsheet apps (Excel, Google Sheets).
 * - UTF-8 BOM so Excel shows Korean correctly.
 * - CSV injection guard: a cell starting with = + - @ (or tab / CR) could
 *   run as a formula, so it is prefixed with a single quote. Numbers are
 *   written as numbers and are not affected.
 */
export const CSV_BOM = "﻿";

export type CsvCell = string | number | null | undefined;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let s = value;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows: CsvCell[][]): string {
  return CSV_BOM + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
