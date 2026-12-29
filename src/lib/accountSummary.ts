// Account summary: each Exp Mode (cash / bank book) as a column - opening balance, receipts, payments, closing balance,
// and the period's net amount under each account head (receipts plus, payments minus). Amounts are Gross.
import { COMPANY } from "./company";

export interface SummaryEntry { payDate: string | null; valueDate: string | null; mode: string | null; head: string | null; rp: string | null; gross: number | null }
/** modes: only these columns; none given = all */
export interface SummaryQuery { from?: string; to?: string; basis?: string; modes?: string[] }
export interface AccountSummary {
  from: string; to: string; basis: "value" | "pay";
  modes: string[];
  opening: number[]; receipt: number[]; payment: number[]; closing: number[];
  heads: { head: string; amounts: number[] }[];
  total: number[];
  /** lines left out: no Receipt / Payment mark, or no date while a date range is asked */
  noSide: number; undated: number;
}

const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");
const text = (v: unknown) => String(v ?? "").trim();
const paise = (v: number) => Math.round(v * 100) / 100;

/** The listed names first, in their order; any other name found in the data after them, A-Z. Matching ignores case. */
function ordered(listed: readonly string[], found: Iterable<string>) {
  const have = new Set(listed.map((x) => x.toLowerCase()));
  const extra = new Map<string, string>();
  for (const f of found) if (!have.has(f.toLowerCase()) && !extra.has(f.toLowerCase())) extra.set(f.toLowerCase(), f);
  return [...listed, ...[...extra.values()].sort((a, b) => a.localeCompare(b))];
}

/**
 * From blank = from the first entry (opening balance nil); To blank = up to the last entry. With a From date, everything
 * before it makes the opening balance.
 */
export function accountSummary(entries: SummaryEntry[], q: SummaryQuery, listed = { modes: COMPANY.accountModes, heads: COMPANY.accountHeads }): AccountSummary {
  const from = day(q.from), to = day(q.to), basis = q.basis === "pay" ? "pay" : "value";
  const only = new Set((q.modes ?? []).map((m) => m.toLowerCase()));
  const wanted = (m: string) => !only.size || only.has(m.toLowerCase());
  let noSide = 0, undated = 0;
  const rows: { mode: string; head: string; amt: number; before: boolean }[] = [];
  for (const e of entries) {
    const gross = Number(e.gross) || 0;
    const mode = text(e.mode) || "(no mode)";
    if (!gross || !wanted(mode)) continue;
    const rp = text(e.rp).toLowerCase();
    if (rp !== "receipt" && rp !== "payment") { noSide++; continue; }
    const d = day(basis === "pay" ? e.payDate : e.valueDate);
    if (!d && (from || to)) { undated++; continue; }
    if (to && d > to) continue;
    rows.push({ mode, head: text(e.head) || "(no head)", amt: rp === "receipt" ? gross : -gross, before: !!from && d < from });
  }
  const modes = ordered(listed.modes, rows.map((r) => r.mode)).filter(wanted);
  const heads = ordered(listed.heads, rows.filter((r) => !r.before).map((r) => r.head));
  const col = new Map(modes.map((m, i) => [m.toLowerCase(), i]));
  const line = new Map(heads.map((h, i) => [h.toLowerCase(), i]));
  const zero = () => modes.map(() => 0);
  const opening = zero(), receipt = zero(), payment = zero();
  const amounts = heads.map(zero);
  for (const r of rows) {
    const c = col.get(r.mode.toLowerCase())!;
    if (r.before) { opening[c] += r.amt; continue; }
    if (r.amt > 0) receipt[c] += r.amt; else payment[c] -= r.amt;
    amounts[line.get(r.head.toLowerCase())!][c] += r.amt;
  }
  return {
    from, to, basis, modes,
    opening: opening.map(paise), receipt: receipt.map(paise), payment: payment.map(paise),
    closing: modes.map((_, i) => paise(opening[i] + receipt[i] - payment[i])),
    heads: heads.map((head, i) => ({ head, amounts: amounts[i].map(paise) })),
    total: modes.map((_, i) => paise(receipt[i] - payment[i])),
    noSide, undated,
  };
}

const dmy = (v: string) => v.split("-").reverse().join("-");
export const periodText = (r: Pick<AccountSummary, "from" | "to">) => `From ${r.from ? dmy(r.from) : "the beginning"} to ${r.to ? dmy(r.to) : "date"}`;

/** Every mode there is to choose from: the listed ones and any other found in the entries. */
export const allModes = (entries: SummaryEntry[]) => ordered(COMPANY.accountModes, entries.filter((e) => Number(e.gross)).map((e) => text(e.mode) || "(no mode)"));
