// Bill-wise pendency: what was billed to the builder (head "Brokerage Recd", Mode "Billing") against what came in under head
// "Billed and Recd". A receipt with the Bill No of a bill is set against that bill; one without (or with a number no bill has) is
// "on account" of its Project and is deducted from that project's outstanding. Amounts are net: Gross + GST - TDS.
import { billKey, billOf } from "./reco/statement";

export type BpRow = Record<string, unknown>;

export interface BpBill {
  key: string; billNo: string; date: string; age: number; client: string; bkgIds: string; director: string; note: string;
  billed: number; received: number; balance: number;
}
export interface BpEntry { docNo: string; date: string; billNo: string; mode: string; project: string; narration: string; amount: number }
export interface BpTotals { billed: number; received: number; outstanding: number; onAccount: number; net: number }
export interface BpProject extends BpTotals { project: string; builder: string; bills: BpBill[]; onAccountRows: BpEntry[] }
export interface BpFilter { builder?: string; project?: string; show?: string }
export interface BpReport {
  projects: BpProject[];
  total: BpTotals;
  /** "Billed and Recd" lines with neither a matching Bill No nor a Project: not deducted anywhere. */
  unadjusted: BpEntry[];
  /** Lines under another head carrying the Bill No of a bill: not counted as received. */
  otherHead: (BpEntry & { head: string })[];
  options: { builders: string[]; projects: string[] };
}

const t = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const is = (v: unknown, x: string) => t(v).toLowerCase() === x;
const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];
const zero = (): BpTotals => ({ billed: 0, received: 0, outstanding: 0, onAccount: 0, net: 0 });
const days = (from: string, to: string) => (from ? Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86400000)) : 0);

/** Signed net amount of a line: a Receipt counts, a Payment (credit note, refund) reduces. */
export const netAmount = (r: BpRow) => {
  const v = n(r.Gross) + n(r.GST) - n(r.TDS);
  return is(r["R/P"], "receipt") ? v : is(r["R/P"], "payment") ? -v : 0;
};

const projectOf = (r: BpRow) => t(r.Project) || t(r.Rcv_Project);
const builderOf = (r: BpRow) => t(r.Rcv_Builder) || t(r.Rcv_FbBuilder);
const entry = (r: BpRow): BpEntry => ({
  docNo: t(r.DocNo), date: t(r.PayDate), billNo: t(r["Bill No"]), mode: t(r.Mode), project: projectOf(r), narration: t(r.Narration), amount: netAmount(r),
});

export function billPendency(rows: BpRow[], filter: BpFilter, today: string): BpReport {
  // bills: the Billing lines, one bill per Bill No (lines of a bill without any number stay one per document)
  const billLines = new Map<string, BpRow[]>();
  for (const r of rows) {
    if (!is(r.Head, "brokerage recd") || !is(r.Mode, "billing")) continue;
    const key = billKey(billOf(t(r["Bill No"]), t(r.DocNo))) || `DOC:${t(r.DocNo)}`;
    billLines.set(key, [...(billLines.get(key) ?? []), r]);
  }

  const received = new Map<string, number>();
  const onAccount = new Map<string, BpRow[]>();
  const unadjusted: BpEntry[] = [], otherHead: (BpEntry & { head: string })[] = [];
  for (const r of rows) {
    if (is(r.Mode, "billing") && is(r.Head, "brokerage recd")) continue;
    const key = billKey(billOf(t(r["Bill No"]), t(r.DocNo)));
    if (!is(r.Head, "billed and recd")) {
      if (t(r["Bill No"]) && billLines.has(key)) otherHead.push({ ...entry(r), head: t(r.Head) });
      continue;
    }
    if (netAmount(r) === 0) continue;
    if (key && billLines.has(key)) received.set(key, (received.get(key) ?? 0) + netAmount(r));
    else {
      const p = projectOf(r).toLowerCase();
      if (p) onAccount.set(p, [...(onAccount.get(p) ?? []), r]);
      else unadjusted.push(entry(r));
    }
  }

  const byProject = new Map<string, BpProject>();
  const projectFor = (name: string, builder: string) => {
    const k = name.toLowerCase();
    let p = byProject.get(k);
    if (!p) { p = { ...zero(), project: name || "(no project)", builder, bills: [], onAccountRows: [] }; byProject.set(k, p); }
    if (!p.builder) p.builder = builder;
    return p;
  };

  for (const [key, lines] of billLines) {
    // a bill split over several bookings sits under the project of its largest line
    const main = [...lines].sort((a, b) => Math.abs(netAmount(b)) - Math.abs(netAmount(a)))[0];
    const billed = lines.reduce((a, r) => a + netAmount(r), 0);
    const got = received.get(key) ?? 0;
    if (Math.abs(billed) < 0.5 && Math.abs(got) < 0.5) continue;
    const date = lines.map((r) => t(r.PayDate)).filter(Boolean).sort()[0] ?? "";
    const others = uniq(lines.map(projectOf)).filter((x) => x.toLowerCase() !== projectOf(main).toLowerCase());
    projectFor(projectOf(main), builderOf(main)).bills.push({
      key, billNo: billOf(t(main["Bill No"]), t(main.DocNo)) || t(main.DocNo), date, age: days(date, today),
      client: uniq(lines.map((r) => t(r.Client))).join(", "), bkgIds: uniq(lines.map((r) => t(r.BkgID))).join(", "),
      director: uniq(lines.map((r) => t(r.Director).split("~")[0])).join(", "), note: others.length ? `also ${others.join(", ")}` : "",
      billed, received: got, balance: billed - got,
    });
  }
  for (const list of onAccount.values()) projectFor(projectOf(list[0]), builderOf(list[0])).onAccountRows.push(...list.map(entry));

  const all = [...byProject.values()];
  for (const p of all) {
    for (const b of p.bills) { p.billed += b.billed; p.received += b.received; p.outstanding += b.balance; }
    p.onAccount = p.onAccountRows.reduce((a, r) => a + r.amount, 0);
    p.net = p.outstanding - p.onAccount;
    p.bills.sort((a, b) => a.date.localeCompare(b.date) || a.billNo.localeCompare(b.billNo, undefined, { numeric: true }));
  }

  const same = (a: string, b?: string) => !b || a.toLowerCase() === b.trim().toLowerCase();
  const pendingOnly = (filter.show ?? "pending") !== "all";
  const shown = all
    .filter((p) => same(p.builder, filter.builder) && same(p.project, filter.project))
    // pending: projects with something open (a bill not squared off, or money on account)
    .filter((p) => !pendingOnly || Math.abs(p.net) >= 0.5 || p.bills.some((b) => Math.abs(b.balance) >= 0.5))
    .map((p) => (pendingOnly ? { ...p, bills: p.bills.filter((b) => Math.abs(b.balance) >= 0.5) } : p))
    .sort((a, b) => b.net - a.net || a.project.localeCompare(b.project));
  const total = zero();
  for (const p of shown) for (const k of Object.keys(total) as (keyof BpTotals)[]) total[k] += p[k];

  return {
    projects: shown, total, unadjusted, otherHead,
    options: {
      builders: uniq(all.map((p) => p.builder)).sort((a, b) => a.localeCompare(b)),
      projects: all.filter((p) => same(p.builder, filter.builder)).map((p) => p.project).sort((a, b) => a.localeCompare(b)),
    },
  };
}
