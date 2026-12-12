// Statement (bank book, bank statement, builder / broker / vendor statement) against Exp entries. Pure.
import { splitDocNo } from "../docNo";
import { amount, dayGap, isoDate, shiftDays, subset, text, type Cell, type Grid, type Result } from "./grid";

export interface StatementOptions {
  /** Debit column means money coming in (a Tally bank book) instead of money going out (a bank's own statement). */
  debitIsIn: boolean;
  /** For a single Amount column: what a positive figure means. "either" = match receipts or payments. */
  amountIs: "in" | "out" | "either";
}
export interface StLine { row: number; date: string; particulars: string; ref: string; value: number; either: boolean; bill?: string }
export interface ExpLine {
  doc: string; payDate: string; valueDate: string; head: string; mode: string; narration: string; rp: string;
  gross: number; gst: number; tds: number; ref: string; bkgId: string; client: string; emp: string; billNo?: string;
}

export const BILL_PREFIX = /^BL[-\s/]/i; // earlier billing entries carry the bill number as the document number: BL-2627UP047-01
/** A bill number as compared: no spaces or punctuation, no "BL-" in front. */
export const billKey = (s: string | null | undefined) => (s ?? "").trim().replace(BILL_PREFIX, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
/** The bill number of an Exp line: the Bill No field, else a document number that starts with "BL-". */
export const billOf = (billNo: string | null | undefined, doc: string | null | undefined) => (billNo ?? "").trim() || (BILL_PREFIX.test(doc ?? "") ? splitDocNo(doc).base ?? "" : "");

interface Cols { date: number; inn: number; out: number; amt: number; ref: number[]; words: number[]; bill: number }

function columnsOf(head: Cell[], o: StatementOptions): Cols | null {
  const h = head.map((c) => text(c).toLowerCase().replace(/\s+/g, " "));
  const find = (re: RegExp) => h.findIndex((x) => re.test(x));
  const all = (re: RegExp) => h.flatMap((x, i) => (re.test(x) ? [i] : []));
  const dates = all(/date/);
  const date = dates.find((i) => /^(txn|transaction|tran|bank|receipt|voucher|payment)?\.? ?date/.test(h[i])) ?? dates[0] ?? -1;
  let inn = find(/inflow|deposit|money in|^receipts?\b(?!.*(no|date))/);
  let out = find(/outflow|withdraw|money out|^payments?\b(?!.*(no|date|mode))/);
  const dr = find(/^(debit|dr\.?)($| |\()/), cr = find(/^(credit|cr\.?)($| |\()/);
  if (inn < 0 && out < 0 && (dr >= 0 || cr >= 0)) { inn = o.debitIsIn ? dr : cr; out = o.debitIsIn ? cr : dr; }
  const amt = inn < 0 && out < 0 ? find(/amount|^amt/) : -1;
  if (date < 0 || (inn < 0 && out < 0 && amt < 0)) return null;
  const taken = new Set([date, inn, out, amt]);
  const ref = all(/chq|cheque|utr|ref|instrument|receipt no|vch no|voucher no/).filter((i) => !taken.has(i));
  const words = all(/particular|narration|description|remark|status|detail|party|name|mode/).filter((i) => !taken.has(i) && !ref.includes(i));
  const bill = find(/bill ?(no|num|ref)|invoice ?(no|num)|vch\.? ?no|voucher ?no/);
  return { date, inn, out, amt, ref, words, bill };
}

/** Finds the heading row (within the first 40 rows) and reads every line that has a date and an amount. */
export function parseStatement(grid: Grid, o: StatementOptions): { lines: StLine[]; headerRow: number; columns: string[] } {
  let at = -1, c: Cols | null = null;
  for (let i = 0; i < Math.min(grid.length, 40) && !c; i++) { c = columnsOf(grid[i] ?? [], o); at = i; }
  if (!c) throw new Error("No heading row found. The sheet needs a Date column and an amount column (Debit / Credit, Deposit / Withdrawal, Inflow / Outflow or Amount).");
  const lines: StLine[] = [];
  for (let i = at + 1; i < grid.length; i++) {
    const r = grid[i] ?? [];
    const date = isoDate(r[c.date]);
    if (!date) continue;
    const join = (idx: number[]) => idx.map((j) => text(r[j])).filter(Boolean).join(" / ");
    const base = { row: i + 1, date, particulars: join(c.words), ref: join(c.ref), bill: c.bill >= 0 ? text(r[c.bill]) : "" };
    if (c.amt >= 0) {
      const v = amount(r[c.amt]);
      if (v) lines.push({ ...base, value: o.amountIs === "out" ? -v : v, either: o.amountIs === "either" });
    } else {
      const inn = c.inn >= 0 ? amount(r[c.inn]) : 0, out = c.out >= 0 ? amount(r[c.out]) : 0;
      if (inn) lines.push({ ...base, value: inn, either: false });
      if (out) lines.push({ ...base, value: -out, either: false });
    }
  }
  const head = grid[at];
  const used = [c.date, c.inn, c.out, c.amt, ...c.ref, ...c.words].filter((i) => i >= 0);
  return { lines, headerRow: at + 1, columns: used.map((i) => text(head[i])) };
}

const sign = (e: ExpLine) => (e.rp.toLowerCase() === "payment" ? -1 : 1);
/** The money that moves through the bank for an Exp line. */
export const cashOf = (e: ExpLine) => sign(e) * (e.gross + e.gst - e.tds);
const grossOf = (e: ExpLine) => sign(e) * (e.gross + e.gst);

const tokens = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).map((x) => x.replace(/^0+/, "")).filter((x) => x.length >= 6 && (x.match(/\d/g)?.length ?? 0) >= 4);

interface St extends StLine { used?: boolean; keys: string[] }
interface Ex extends ExpLine { used?: boolean; keys: string[] }
interface Match { st: St[]; ex: Ex[]; how: string; note: string }

export function reconcile(statement: StLine[], exp: ExpLine[], opt: { days: number; title: string; billing?: boolean }): Result {
  if (!statement.length) throw new Error("The statement has no line with a date and an amount.");
  const dates = statement.map((s) => s.date).sort();
  const from = dates[0], to = dates[dates.length - 1];
  const dated = (e: ExpLine) => e.payDate || e.valueDate;
  const inWindow = (e: ExpLine) => dated(e) !== "" && dated(e) >= shiftDays(from, -opt.days) && dated(e) <= shiftDays(to, opt.days);
  const inPeriod = (e: ExpLine) => dated(e) >= from && dated(e) <= to;
  const billing = !!opt.billing;
  // a bill is Gross + GST; TDS is taken off later, when it is paid
  if (billing) exp = exp.map((e) => ({ ...e, tds: 0 }));

  const S: St[] = statement.map((s) => ({ ...s, keys: tokens(`${s.ref} ${s.particulars}`) }));
  const zero = exp.filter((e) => cashOf(e) === 0 && grossOf(e) === 0).length;
  const E: Ex[] = exp.filter((e) => cashOf(e) !== 0 || grossOf(e) !== 0).map((e) => ({ ...e, keys: tokens(e.ref) }));
  const matches: Match[] = [];
  const take = (st: St[], ex: Ex[], how: string, note = "") => { st.forEach((s) => (s.used = true)); ex.forEach((e) => (e.used = true)); matches.push({ st, ex, how, note }); };

  const same = (s: St, v: number) => (s.either ? Math.abs(Math.abs(s.value) - Math.abs(v)) : Math.abs(s.value - v)) < 1;
  const shares = (s: St, e: Ex) => e.keys.some((k) => s.keys.includes(k));
  const gap = (s: St, e: Ex) => Math.min(dayGap(s.date, e.payDate), dayGap(s.date, e.valueDate));
  /** One statement line to one Exp line; the closest pairs are settled first so a repeated amount does not steal another line's partner. */
  const pairs = (ok: (s: St, e: Ex) => boolean, how: string, note: (s: St, e: Ex) => string = () => "") => {
    const cand: [number, St, Ex][] = [];
    for (const s of S) if (!s.used) for (const e of E) if (!e.used && ok(s, e)) cand.push([gap(s, e), s, e]);
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, s, e] of cand) if (!s.used && !e.used) take([s], [e], how, note(s, e));
  };
  const tdsNote = "Statement shows the amount without TDS taken off";

  // billing: all statement lines and all Exp lines of one bill number together (one bill is often booked booking-wise as -01, -02 ...)
  if (billing) {
    const byBill = new Map<string, Ex[]>();
    for (const e of E) { const k = billKey(billOf(e.billNo, e.doc)); if (k.length >= 3) byBill.set(k, [...(byBill.get(k) ?? []), e]); }
    for (const [k, ex] of byBill) {
      const st = S.filter((s) => !s.used && billKey(s.bill) === k);
      if (!st.length) continue;
      const a = st.reduce((t, s) => t + Math.abs(s.value), 0), b = Math.abs(ex.reduce((t, e) => t + cashOf(e), 0));
      const lines = ex.length > 1 ? `${ex.length} Exp lines` : "";
      if (Math.abs(a - b) < 2) take(st, ex, "Bill No and amount", lines);
      else take(st, ex, "AMOUNT DIFFERS", ["Same Bill No", lines].filter(Boolean).join(", "));
    }
  }
  pairs((s, e) => shares(s, e) && same(s, cashOf(e)), "Chq / UTR no. and amount");
  pairs((s, e) => gap(s, e) === 0 && same(s, cashOf(e)), "Date and amount");
  pairs((s, e) => gap(s, e) === 0 && e.tds !== 0 && same(s, grossOf(e)), "Date and gross amount", () => tdsNote);
  pairs((s, e) => gap(s, e) <= opt.days && same(s, cashOf(e)), "Amount, date differs", (s, e) => `${gap(s, e)} day(s) apart`);
  pairs((s, e) => gap(s, e) <= opt.days && e.tds !== 0 && same(s, grossOf(e)), "Gross amount, date differs", () => tdsNote);
  // one statement line entered as several Exp lines, and the other way round (same day)
  const dir = (a: number, b: number, either: boolean) => either || Math.sign(a) === Math.sign(b);
  for (const s of S) {
    if (s.used) continue;
    const pool = E.filter((e) => !e.used && gap(s, e) === 0 && dir(s.value, cashOf(e), s.either));
    const set = subset(pool, (e) => Math.abs(cashOf(e)), Math.abs(s.value));
    if (set) take([s], set, "One statement line = several Exp lines");
  }
  for (const e of E) {
    if (e.used) continue;
    const pool = S.filter((s) => !s.used && gap(s, e) === 0 && dir(s.value, cashOf(e), s.either));
    const set = subset(pool, (s) => Math.abs(s.value), Math.abs(cashOf(e)));
    if (set) take(set, [e], "Several statement lines = one Exp line");
  }
  pairs((s, e) => shares(s, e) && dir(s.value, cashOf(e), s.either), "AMOUNT DIFFERS", () => "Same Chq / UTR no.");

  const value = (s: St, e: Ex) => (s.either ? Math.sign(s.value) * Math.abs(cashOf(e)) : cashOf(e));
  const matchRows: Cell[][] = matches.map((m, i) => {
    const st = m.st.reduce((a, s) => a + s.value, 0);
    const ex = m.ex.reduce((a, e) => a + value(m.st[0], e), 0);
    const grossUsed = m.how.toLowerCase().includes("gross");
    const own = billing ? [...new Set(m.ex.map((e) => billOf(e.billNo, e.doc)).filter(Boolean))] : [];
    const theirs = billing ? billKey(m.st[0].bill) : "";
    const note = theirs && own.length && !own.some((x) => billKey(x) === theirs) ? [m.note, `Bill No differs: statement ${m.st[0].bill}, Exp ${own.join(" + ")}`].filter(Boolean).join(". ") : m.note;
    return [
      i + 1, m.how, note, m.st.map((s) => s.row).join(", "), m.st[0].date, m.st.map((s) => s.particulars).join(" + "), st,
      m.ex.map((e) => e.doc).join(" + "), m.ex[0].payDate, m.ex.map((e) => e.head).join(" + "), m.ex.map((e) => e.narration).join(" + "), m.ex.map((e) => e.bkgId).filter(Boolean).join(" + "), ex,
      grossUsed ? 0 : Math.round((st - ex) * 100) / 100,
    ];
  });

  const possibleExp = (s: St) => E.filter((e) => !e.used && same(s, cashOf(e))).sort((a, b) => gap(s, a) - gap(s, b)).slice(0, 3).map((e) => `${e.doc} (${e.payDate || e.valueDate})`).join(", ");
  const possibleSt = (e: Ex) => S.filter((s) => !s.used && same(s, cashOf(e))).sort((a, b) => gap(a, e) - gap(b, e)).slice(0, 3).map((s) => `row ${s.row} (${s.date})`).join(", ");
  const onlySt = S.filter((s) => !s.used);
  const onlyExp = E.filter((e) => !e.used && inPeriod(e));
  const differs = matches.filter((m) => m.how === "AMOUNT DIFFERS");
  const sum = <T,>(list: T[], f: (x: T) => number) => Math.round(list.reduce((a, x) => a + f(x), 0) * 100) / 100;
  const periodExp = E.filter(inPeriod);

  const warnings: string[] = [];
  if (!periodExp.length) warnings.push("No Exp entry of this selection falls in the statement period. Check the Mode / party filter.");
  if (zero) warnings.push(`${zero} Exp line(s) with zero amount were left out.`);
  const undated = E.filter((e) => !dated(e)).length;
  if (undated) warnings.push(`${undated} Exp line(s) of this selection have no PayDate or ValueDate and could not be matched.`);

  return {
    title: opt.title,
    warnings,
    summary: [
      ["Statement period", `${from} to ${to}`],
      ["Statement lines", S.length],
      ["Statement net (in - out)", sum(S, (s) => s.value)],
      ["Exp lines in the period", periodExp.length],
      [billing ? "Exp total in the period (Gross + GST)" : "Exp net in the period (Gross + GST - TDS)", sum(periodExp, cashOf)],
      ["Matches", matches.length - differs.length],
      ["Amount differs", differs.length],
      ["In statement, not in Exp (lines)", onlySt.length],
      ["In statement, not in Exp (net)", sum(onlySt, (s) => s.value)],
      ["In Exp, not in statement (lines)", onlyExp.length],
      ["In Exp, not in statement (net)", sum(onlyExp, cashOf)],
    ],
    sheets: [
      { name: "In statement not in Exp", head: ["Statement row", "Date", "Particulars", billing ? "Bill No" : "Chq / UTR / Ref", "Amount (in +, out -)", "Possible Exp line (same amount)"], rows: onlySt.map((s) => [s.row, s.date, s.particulars, billing ? s.bill || s.ref : s.ref, s.value, possibleExp(s)]), money: [4], dates: [1] },
      { name: "In Exp not in statement", head: ["DocNo", "PayDate", "ValueDate", "Head", "Mode", "Narration", "BkgID", "Emp", "Amount (in +, out -)", "Possible statement line (same amount)"], rows: onlyExp.map((e) => [billing && e.billNo ? `${e.doc} (bill ${e.billNo})` : e.doc, e.payDate, e.valueDate, e.head, e.mode, e.narration, e.bkgId, e.emp, cashOf(e), possibleSt(e)]), money: [8], dates: [1, 2] },
      { name: "Matched", head: ["Match #", "How matched", "Note", "Statement row", "Statement date", "Particulars", "Statement amount", "Exp DocNo", "Exp PayDate", "Head", "Narration", "BkgID", "Exp amount", "Difference"], rows: matchRows.sort((a, b) => Number(b[1] === "AMOUNT DIFFERS") - Number(a[1] === "AMOUNT DIFFERS")), money: [6, 12, 13], dates: [4, 8], note: "Lines with differing amounts are listed first." },
    ],
  };
}
