// Two periods side by side: bookings (by BkgLoginDate) and Exp (by ValueDate). Pure.
import { isoDate, text, type Cell, type Result } from "./grid";

export interface PeriodBooking { date: unknown; status: string; group: string; area: number; value: number; coRev: number }
export interface PeriodExp { date: unknown; head: string; type: string; signed: number }
export interface Period { from: string; to: string }

const MEASURES = ["Bookings", "Area", "Total cost", "CoRev", "Cancelled"] as const;
const zero = () => [0, 0, 0, 0, 0];
const pct = (a: number, b: number): Cell => (b ? `${a >= b ? "+" : ""}${Math.round(((a - b) / Math.abs(b)) * 100)}%` : "");
const within = (d: string, p: Period) => d >= p.from && d <= p.to;

export function comparePeriods(bookings: PeriodBooking[], exps: PeriodExp[], a: Period, b: Period, groupName: string, sold: string[]): Result {
  const groups = new Map<string, { a: number[]; b: number[] }>();
  const total = { a: zero(), b: zero() };
  const months = new Map<string, number[]>();
  for (const r of bookings) {
    const d = isoDate(r.date);
    if (!d) continue;
    const isSold = sold.includes(r.status), cancelled = r.status === "Cancel";
    if (!isSold && !cancelled) continue;
    const add = isSold ? [1, r.area, r.value, r.coRev, 0] : [0, 0, 0, 0, 1];
    for (const side of ["a", "b"] as const) {
      if (!within(d, side === "a" ? a : b)) continue;
      const key = r.group || "(blank)";
      const g = groups.get(key) ?? { a: zero(), b: zero() };
      add.forEach((v, i) => { g[side][i] += v; total[side][i] += v; });
      groups.set(key, g);
    }
    const m = months.get(d.slice(0, 7)) ?? zero();
    add.forEach((v, i) => (m[i] += v));
    months.set(d.slice(0, 7), m);
  }

  const cells = (g: { a: number[]; b: number[] }): Cell[] => MEASURES.flatMap((_, i) => [Math.round(g.a[i]), Math.round(g.b[i]), pct(g.a[i], g.b[i])]);
  const rows: Cell[][] = [...groups].sort((x, y) => y[1].a[3] - x[1].a[3] || y[1].a[0] - x[1].a[0]).map(([k, g]) => [k, ...cells(g)]);
  if (rows.length) rows.push(["TOTAL", ...cells(total)]);

  const heads = new Map<string, { type: string; a: number; b: number }>();
  for (const e of exps) {
    const d = isoDate(e.date);
    if (!d) continue;
    for (const side of ["a", "b"] as const) {
      if (!within(d, side === "a" ? a : b)) continue;
      const h = heads.get(e.head) ?? { type: e.type, a: 0, b: 0 };
      h[side] += e.signed;
      heads.set(e.head, h);
    }
  }
  const expRows: Cell[][] = [...heads].sort((x, y) => x[1].type.localeCompare(y[1].type) || x[0].localeCompare(y[0]))
    .map(([head, h]) => [h.type, head, Math.round(h.a), Math.round(h.b), Math.round(h.a - h.b), pct(h.a, h.b)]);

  // the 12 months ending with period A, against the same month a year earlier
  const [y, m] = a.to.split("-").map(Number);
  const monthAt = (back: number) => new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 7);
  const trend: Cell[][] = Array.from({ length: 12 }, (_, i) => 11 - i).map((back) => {
    const cur = months.get(monthAt(back)) ?? zero(), prev = months.get(monthAt(back + 12)) ?? zero();
    return [monthAt(back), cur[0], prev[0], Math.round(cur[3]), Math.round(prev[3]), pct(cur[3], prev[3]), cur[4]];
  });

  return {
    title: `Period A ${a.from} to ${a.to} vs period B ${b.from} to ${b.to}`,
    warnings: [],
    summary: MEASURES.flatMap((name, i): [string, Cell][] => [[`${name}: A / B`, `${Math.round(total.a[i]).toLocaleString("en-IN")} / ${Math.round(total.b[i]).toLocaleString("en-IN")} ${pct(total.a[i], total.b[i])}`]]),
    sheets: [
      { name: `By ${groupName}`, head: [groupName, ...MEASURES.flatMap((x) => [`${x} A`, `${x} B`, `${x} change`])], rows, money: MEASURES.flatMap((_, i) => [1 + i * 3, 2 + i * 3]), note: "Live and Not Live bookings by booking date; Cancelled = bookings of that date now cancelled." },
      { name: "Exp by head", head: ["Type", "Head", "Period A", "Period B", "A - B", "Change"], rows: expRows, money: [2, 3, 4], note: "Signed Gross by ValueDate: receipts +, payments -." },
      { name: "Monthly trend", head: ["Month", "Bookings", "Bookings a year earlier", "CoRev", "CoRev a year earlier", "CoRev change", "Cancelled"], rows: trend, money: [3, 4] },
    ],
  };
}

/** Default: this financial year to date (1 April), against the same dates a year earlier. */
export function defaultPeriods(today: string): { a: Period; b: Period } {
  const [y, m] = today.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  const back = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`.replace(/-02-29$/, "-02-28");
  const a = { from: `${start}-04-01`, to: today };
  return { a, b: { from: back(a.from), to: back(a.to) } };
}
