// NOC balance: what each NOC brought in ("Brokerage Recd", Mode "NOC") less what was used out of it (Builder Deposit, Cost
// Adjusted ...). The NOC No is the Bill No field; where that is blank it is taken from the document number (NOC-0419-07 is
// NOC-0419). WIP and Missing document numbers run one per line, so until a NOC No is entered those are netted per booking.
// Amounts are Gross, receipts +, payments -. A NOC with nothing left pending is not shown; the balance of an actual NOC and
// that of a WIP one are kept apart.
import { splitDocNo } from "./docNo";
import { billKey } from "./reco/statement";

export type NocRow = Record<string, unknown>;
export type NocKind = "noc" | "wip" | "missing" | "nonumber";

export interface NocSums { brokerage: number; deposit: number; adjusted: number; other: number; noc: number; wip: number; balance: number }
export interface NocLine {
  docNo: string; date: string; head: string; mode: string; rp: string; amount: number; project: string; bkgId: string; client: string; narration: string;
}
export interface NocItem extends NocSums {
  key: string; nocNo: string; kind: NocKind; date: string; age: number; builder: string; project: string; clients: string[];
  bkgIds: string[]; note: string; lines: NocLine[];
}
export interface NocProject extends NocSums { project: string; builder: string; nocs: NocItem[] }
export interface NocFilter { builder?: string; project?: string; show?: string }
export interface NocReport {
  projects: NocProject[];
  total: NocSums;
  count: number;
  options: { builders: string[]; projects: string[] };
}

const t = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const is = (v: unknown, x: string) => t(v).toLowerCase() === x;
const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];
const zero = (): NocSums => ({ brokerage: 0, deposit: 0, adjusted: 0, other: 0, noc: 0, wip: 0, balance: 0 });
const SUMS = Object.keys(zero()) as (keyof NocSums)[];
const days = (from: string, to: string) => (from ? Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86400000)) : 0);
const isNocNumber = (s: string) => /^(noc|wip)/i.test(s);
const loose = (s: string) => /^wip/i.test(s) || /^noc[-\s]?missing/i.test(s);

export const signedGross = (r: NocRow) => (is(r["R/P"], "receipt") ? n(r.Gross) : is(r["R/P"], "payment") ? -n(r.Gross) : 0);

const projectOf = (r: NocRow) => t(r.Project) || t(r.Rcv_Project);
const builderOf = (r: NocRow) => t(r.Rcv_Builder) || t(r.Rcv_FbBuilder);

/** The NOC a line belongs to, from its own fields: null when it has nothing that names one. */
function numberOf(r: NocRow): { key: string; nocNo: string; kind: NocKind } | null {
  const typed = t(r["Bill No"]);
  if (typed) return { key: billKey(typed) || typed, nocNo: typed, kind: kindOf(typed, "noc") };
  const doc = t(r.DocNo);
  if (loose(doc)) {
    const label = /^wip/i.test(doc) ? "WIP" : "NOC-Missing";
    const who = t(r.BkgID) || t(r.Client) || doc;
    return { key: `${label}|${who.toUpperCase()}`, nocNo: `${label} (${who})`, kind: kindOf(label) };
  }
  const base = splitDocNo(doc).base ?? doc;
  return base ? { key: billKey(base) || base, nocNo: base, kind: kindOf(base) } : null;
}

/** `plain` is what a number without NOC / WIP in it counts as: a typed NOC No is a NOC, a bare document number is not. */
function kindOf(no: string, plain: NocKind = "nonumber"): NocKind {
  if (/^wip/i.test(no)) return "wip";
  if (/missing/i.test(no)) return "missing";
  return /^noc/i.test(no) ? "noc" : plain;
}

export function nocBalance(rows: NocRow[], filter: NocFilter, today: string): NocReport {
  const isBill = (r: NocRow) => is(r.Mode, "billing") && is(r.Head, "brokerage recd");
  const groups = new Map<string, { nocNo: string; kind: NocKind; rows: NocRow[] }>();
  const add = (no: { key: string; nocNo: string; kind: NocKind }, r: NocRow) => {
    const g = groups.get(no.key);
    if (g) g.rows.push(r);
    else groups.set(no.key, { nocNo: no.nocNo, kind: no.kind, rows: [r] });
  };

  // every Mode NOC line, then lines paid another way that name one of those NOCs (or a NOC / WIP number)
  for (const r of rows) if (is(r.Mode, "noc")) { const no = numberOf(r); if (no) add(no, r); }
  for (const r of rows) {
    if (is(r.Mode, "noc") || isBill(r)) continue;
    const typed = t(r["Bill No"]);
    if (!typed && !isNocNumber(t(r.DocNo))) continue;
    const no = numberOf(r);
    if (no && (groups.has(no.key) || isNocNumber(typed || t(r.DocNo)))) add(no, r);
  }

  const items: NocItem[] = [...groups].map(([key, g]) => {
    const sums = zero();
    for (const r of g.rows) {
      const v = signedGross(r);
      if (is(r.Head, "brokerage recd")) sums.brokerage += v;
      else if (is(r.Head, "builder deposit")) sums.deposit += v;
      else if (is(r.Head, "cost adjusted")) sums.adjusted += v;
      else sums.other += v;
      sums.balance += v;
    }
    if (g.kind === "wip") sums.wip = sums.balance;
    else sums.noc = sums.balance;
    // a NOC used across projects sits under the project of its brokerage receipt, else of its largest line
    const main = [...g.rows].sort((a, b) => Number(is(b.Head, "brokerage recd")) - Number(is(a.Head, "brokerage recd")) || Math.abs(signedGross(b)) - Math.abs(signedGross(a)))[0];
    const date = g.rows.map((r) => t(r.PayDate)).filter(Boolean).sort()[0] ?? "";
    const others = uniq(g.rows.map(projectOf)).filter((x) => x.toLowerCase() !== projectOf(main).toLowerCase());
    const lines = g.rows.map((r) => ({
      docNo: t(r.DocNo), date: t(r.PayDate), head: t(r.Head), mode: t(r.Mode), rp: t(r["R/P"]), amount: signedGross(r),
      project: projectOf(r), bkgId: t(r.BkgID), client: t(r.Client), narration: t(r.Narration),
    })).sort((a, b) => a.date.localeCompare(b.date) || a.docNo.localeCompare(b.docNo, undefined, { numeric: true }));
    return {
      ...sums, key, nocNo: g.nocNo, kind: g.kind, date, age: days(date, today), builder: builderOf(main), project: projectOf(main) || "(no project)",
      clients: uniq(lines.map((l) => l.client)), bkgIds: uniq(lines.map((l) => l.bkgId)), note: others.length ? `also ${others.join(", ")}` : "", lines,
    };
  });

  const same = (a: string, b?: string) => !b || a.toLowerCase() === b.trim().toLowerCase();
  // only what is still pending: a NOC squared off to nil is left out
  const open = items.filter((i) => Math.abs(i.balance) >= 0.5);
  const show = filter.show ?? "open";
  const wanted = (i: NocItem) => show === "wip" ? i.kind === "wip"
    : show === "noc" ? i.kind !== "wip"
    : show === "missing" ? i.kind === "missing" || i.kind === "nonumber"
    : true;
  const shown = open.filter((i) => same(i.builder, filter.builder) && same(i.project, filter.project) && wanted(i));

  const byProject = new Map<string, NocProject>();
  for (const i of shown) {
    const k = i.project.toLowerCase();
    let p = byProject.get(k);
    if (!p) { p = { ...zero(), project: i.project, builder: i.builder, nocs: [] }; byProject.set(k, p); }
    if (!p.builder) p.builder = i.builder;
    p.nocs.push(i);
  }
  const total = zero();
  const projects = [...byProject.values()].sort((a, b) => a.project.localeCompare(b.project));
  for (const p of projects) {
    for (const i of p.nocs) for (const f of SUMS) p[f] += i[f];
    for (const f of SUMS) total[f] += p[f];
    p.nocs.sort((a, b) => a.date.localeCompare(b.date) || a.nocNo.localeCompare(b.nocNo, undefined, { numeric: true }));
  }

  return {
    projects, total, count: shown.length,
    options: {
      builders: uniq(open.map((i) => i.builder)).sort((a, b) => a.localeCompare(b)),
      projects: uniq(open.filter((i) => same(i.builder, filter.builder)).map((i) => i.project)).sort((a, b) => a.localeCompare(b)),
    },
  };
}
