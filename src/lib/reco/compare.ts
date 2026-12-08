// Two versions of a sheet (old and new) compared row by row on a key column. Pure (runs in the browser).
import { amount, isoDate, text, type Cell, type Grid, type Result } from "./grid";

/** The heading row: the first row (within 20) with the most filled cells. */
export function headerRowOf(grid: Grid): number {
  let best = 0, count = 0;
  for (let i = 0; i < Math.min(grid.length, 20); i++) {
    const n = (grid[i] ?? []).filter((c) => text(c) !== "").length;
    if (n > count) { best = i; count = n; }
  }
  return best;
}
export const headingsOf = (grid: Grid) => (grid[headerRowOf(grid)] ?? []).map(text);

/** Same value written differently (1,000 / 1000.00, 05-12-2026 / 2026-12-05, extra spaces) is not a change. */
function norm(v: Cell): string {
  const s = text(v).replace(/\s+/g, " ");
  if (!s) return "";
  const d = typeof v === "string" ? isoDate(s) : "";
  if (d) return d;
  if (/^[-(]?[\d,]+(\.\d+)?\)?$/.test(s) && !/^0\d/.test(s)) return String(Math.round(amount(s) * 100) / 100);
  return s;
}

function index(grid: Grid, keys: string[]) {
  const at = headerRowOf(grid);
  const head = (grid[at] ?? []).map(text);
  const cols = keys.map((k) => {
    const i = head.findIndex((h) => h.toLowerCase() === k.toLowerCase());
    if (i < 0) throw new Error(`Column "${k}" is not in both files.`);
    return i;
  });
  const rows = new Map<string, Cell[]>();
  const seen = new Map<string, number>();
  let blank = 0, repeats = 0;
  for (const r of grid.slice(at + 1)) {
    if (!r.some((c) => text(c) !== "")) continue;
    const base = cols.map((i) => norm(r[i] ?? null)).join(" | ");
    if (!base.replace(/[ |]/g, "")) { blank++; continue; }
    // a key that repeats is paired in order of appearance
    const n = (seen.get(base.toUpperCase()) ?? 0) + 1;
    seen.set(base.toUpperCase(), n);
    if (n === 2) repeats++;
    rows.set(n === 1 ? base.toUpperCase() : `${base.toUpperCase()} #${n}`, r);
  }
  return { head, rows, cols, blank, repeats };
}

export function compareGrids(before: Grid, after: Grid, keys: string[]): Result {
  const a = index(before, keys), b = index(after, keys);
  const inA = new Map(a.head.map((h, i) => [h.toLowerCase(), i]));
  const common = b.head.flatMap((h, j) => (h && inA.has(h.toLowerCase()) && !b.cols.includes(j) ? [{ name: h, i: inA.get(h.toLowerCase())!, j }] : []));
  const changes: Cell[][] = [], added: Cell[][] = [], removed: Cell[][] = [];
  const perColumn = new Map<string, { n: number; diff: number }>();
  let changedRows = 0, same = 0;
  for (const [key, r] of b.rows) {
    const old = a.rows.get(key);
    if (!old) { added.push(b.head.map((_, i) => r[i] ?? null)); continue; }
    let any = false;
    for (const c of common) {
      const x = norm(old[c.i] ?? null), y = norm(r[c.j] ?? null);
      if (x === y) continue;
      any = true;
      const numeric = (x === "" || Number.isFinite(Number(x))) && (y === "" || Number.isFinite(Number(y)));
      const diff = numeric ? Math.round((Number(y) - Number(x)) * 100) / 100 : null;
      const t = perColumn.get(c.name) ?? { n: 0, diff: 0 };
      t.n++; t.diff += diff ?? 0; perColumn.set(c.name, t);
      changes.push([key, c.name, old[c.i] ?? null, r[c.j] ?? null, diff]);
    }
    if (any) changedRows++; else same++;
  }
  for (const [key, r] of a.rows) if (!b.rows.has(key)) removed.push(a.head.map((_, i) => r[i] ?? null));

  const warnings: string[] = [];
  const onlyOld = a.head.filter((h) => h && !b.head.some((x) => x.toLowerCase() === h.toLowerCase()));
  const onlyNew = b.head.filter((h) => h && !inA.has(h.toLowerCase()));
  if (onlyOld.length) warnings.push(`Columns only in the old file (not compared): ${onlyOld.join(", ")}`);
  if (onlyNew.length) warnings.push(`Columns only in the new file (not compared): ${onlyNew.join(", ")}`);
  if (a.repeats || b.repeats) warnings.push(`The key repeats (${a.repeats} in old, ${b.repeats} in new): repeated rows are paired in order. Add a second key column if that is not right.`);
  if (a.blank || b.blank) warnings.push(`Rows with a blank key were skipped: ${a.blank} in old, ${b.blank} in new.`);

  return {
    title: `Changes by ${keys.join(" + ")}`,
    warnings,
    summary: [["Rows in old", a.rows.size], ["Rows in new", b.rows.size], ["Added", added.length], ["Removed", removed.length], ["Changed rows", changedRows], ["Unchanged rows", same]],
    sheets: [
      { name: "Changed", head: [keys.join(" + "), "Column", "Old", "New", "New - Old"], rows: changes, money: [4] },
      { name: "Added", head: b.head, rows: added },
      { name: "Removed", head: a.head, rows: removed },
      { name: "By column", head: ["Column", "Rows changed", "Total New - Old"], rows: [...perColumn].sort((x, y) => y[1].n - x[1].n).map(([k, v]) => [k, v.n, Math.round(v.diff * 100) / 100]), money: [2] },
    ],
  };
}
