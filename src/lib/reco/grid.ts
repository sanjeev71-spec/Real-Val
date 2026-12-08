// Shared by the reconciliation and compare tools: plain cell values, and the result shape they all produce. Pure (server and browser).

export type Cell = string | number | null;
export type Grid = Cell[][];

export interface Sheet {
  name: string;
  head: string[];
  rows: Cell[][];
  /** column indexes shown as amounts / as dates (cells are yyyy-mm-dd) */
  money?: number[];
  dates?: number[];
  note?: string;
}
export interface Result {
  title: string;
  summary: [string, Cell][];
  sheets: Sheet[];
  warnings: string[];
}

export const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
export const upper = (v: unknown) => text(v).toUpperCase();

/** "1,23,456.50", "(500)", "₹ 10", " -   " -> number (blank or a dash = 0). */
export function amount(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = text(v).replace(/[,₹\s]|rs\.?|inr/gi, "").replace(/(dr|cr)$/i, "");
  if (!s || s === "-") return 0;
  const neg = /^\(.*\)$/.test(s);
  const n = Number(neg ? s.slice(1, -1) : s);
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) => {
  const year = y < 100 ? 2000 + y : y;
  const t = new Date(Date.UTC(year, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : "";
};

/** Date cell -> yyyy-mm-dd ("" when it is not a date). Typed numeric dates are read day first (Indian style). */
export function isoDate(v: unknown): string {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "number") return v > 30000 && v < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10) : "";
  const s = text(v);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})(\s|$)/.exec(s);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/., ]+(\d{2}|\d{4})(\s|$)/.exec(s);
  if (m) { const mon = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); return mon < 0 ? "" : iso(+m[3], mon + 1, +m[1]); }
  return "";
}

export const dayGap = (a: string, b: string) => (a && b ? Math.abs(Date.parse(a) - Date.parse(b)) / 86400000 : 9999);
export const shiftDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);

/** Two or more of `items` (from the first 14) that add up to `target` within 1 paisa-rounding, or null. */
export function subset<T>(items: T[], value: (x: T) => number, target: number, tolerance = 1, max = 6): T[] | null {
  const pool = items.slice(0, 14);
  let found: T[] | null = null;
  const go = (from: number, pick: T[], sum: number) => {
    if (found) return;
    if (pick.length >= 2 && Math.abs(sum - target) <= tolerance) { found = [...pick]; return; }
    if (pick.length >= max) return;
    for (let i = from; i < pool.length; i++) { pick.push(pool[i]); go(i + 1, pick, sum + value(pool[i])); pick.pop(); }
  };
  go(0, [], 0);
  return found;
}
