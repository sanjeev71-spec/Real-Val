import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { dashContext } from "@/lib/dashPage";
import { companyFigures } from "@/lib/calc/companyDash";
import { codeOf, serialToIso } from "@/lib/calc/excel";
import { fmtNum } from "@/lib/format";
import { COMPANY } from "@/lib/company";
import DashFilters from "@/components/DashFilters";
import { HBarChart, Tile, change, cr } from "@/components/DashCharts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const lc = (s: string | undefined) => (s ?? "").trim().toLowerCase();
const dmy = (iso: string) => iso.split("-").reverse().join("-");
const amt = (v: number) => (Math.abs(v) < 0.5 ? "-" : fmtNum(Math.round(v)));
const neg = (v: number) => (v < -0.5 ? "text-red-600" : "");

export default async function CompanyDashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(["master"]);
  const cfg = COMPANY.companyDash;
  if (!cfg) notFound();
  const q = await searchParams;
  const c = await dashContext({ from: q.from, to: q.to });
  const { bks, exps, from, to, fromIso, toIso } = c;

  const f = companyFigures(bks, exps, from, to, cfg);
  const len = to - from + 1;
  const pf = companyFigures(bks, exps, from - len, from - 1, cfg);
  const prevLabel = `vs ${dmy(serialToIso(from - len)!)} to ${dmy(serialToIso(from - 1)!)} (the same length of time just before)`;
  const d = (now: number, before: number) => change(now, before);
  const director = c.directors.find((x) => lc(codeOf(x.name)) === lc(cfg.director))?.name
    ?? exps.find((e) => lc(codeOf(e.director ?? "")) === lc(cfg.director))?.director ?? cfg.director;
  const headRows = [...f.heads].filter(([, v]) => Math.abs(v) > 0.5).sort((a, b) => b[1] - a[1]);

  // ---- loans: Loan Taken / Loan Repaid by sub-ledger (the Narration), every entry paid up to the end of the period
  const loans = new Map<string, { taken: number; repaid: number }>();
  for (const e of exps) {
    const h = lc(e.head);
    if ((h !== "loan taken" && h !== "loan repaid") || e.date > to) continue;
    const k = (e.narration ?? "").trim() || "(no narration)";
    const x = loans.get(k) ?? { taken: 0, repaid: 0 };
    if (h === "loan taken") x.taken += e.signed; else x.repaid += e.signed;
    loans.set(k, x);
  }
  const loanRows = [...loans].map(([name, x]) => ({ name, ...x, pending: x.taken + x.repaid })).sort((a, b) => b.pending - a.pending);
  const loanTot = loanRows.reduce((s, r) => ({ taken: s.taken + r.taken, repaid: s.repaid + r.repaid, pending: s.pending + r.pending }), { taken: 0, repaid: 0, pending: 0 });

  // ---- Exp summary: Heads x Modes, SignedGross of the entries paid in the period; a Head with both receipts and payments is netted
  const inPeriod = exps.filter((e) => e.date >= from && e.date <= to);
  const modes = [...new Set(inPeriod.map((e) => e.mode.trim() || "(blank)"))].sort((a, b) => a.localeCompare(b));
  const grid = new Map<string, Map<string, number>>();
  for (const e of inPeriod) {
    const m = e.mode.trim() || "(blank)";
    const row = grid.get(e.head) ?? new Map<string, number>();
    row.set(m, (row.get(m) ?? 0) + e.signed);
    grid.set(e.head, row);
  }
  const sumRow = (r: Map<string, number>) => [...r.values()].reduce((s, v) => s + v, 0);
  const all = [...grid].map(([head, r]) => ({ head, r, total: sumRow(r) })).filter((x) => Math.abs(x.total) > 0.5 || [...x.r.values()].some((v) => Math.abs(v) > 0.5));
  const receipts = all.filter((x) => x.total > 0).sort((a, b) => b.total - a.total);
  const payments = all.filter((x) => x.total <= 0).sort((a, b) => a.total - b.total);
  const colTot = (rows: typeof all, m?: string) => rows.reduce((s, x) => s + (m === undefined ? x.total : x.r.get(m) ?? 0), 0);

  const plLine = (label: string, v: number, opts: { strong?: boolean; less?: boolean; indent?: boolean } = {}) => (
    <tr key={label} className={opts.strong ? "border-t-2 border-slate-300 font-semibold" : "border-t border-[var(--line)]"}>
      <td className={`py-1.5 ${opts.indent ? "pl-5 text-[var(--muted)]" : ""}`}>{opts.less ? "less " : ""}{label}</td>
      <td className={`py-1.5 text-right tabular-nums ${neg(opts.less ? -v : v)}`}>{opts.less && Math.abs(v) > 0.5 ? `(${amt(v)})` : amt(v)}</td>
    </tr>
  );
  const th = "px-2 py-1.5 text-right font-semibold";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <h1 className="h1">Company Performance &amp; P&amp;L Dashboard</h1>
          <p className="text-sm text-[var(--muted)]">Bookings of {dmy(fromIso)} to {dmy(toIso)} · company expenses = Exp of Director <b className="text-[var(--ink)]">{director.split("~")[0]}</b></p>
        </div>
        <div className="ml-auto"><DashFilters periodOnly from={fromIso} to={toIso} director="" builder="" project="" directors={[]} builders={[]} projects={[]} /></div>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-flow-col md:auto-cols-fr">
        <Tile label="CoRev" value={cr(f.coRev)} sub={`${f.sold} sold booking${f.sold === 1 ? "" : "s"} (Live + Not Live)`} colour="#2563eb" delta={d(f.coRev, pf.coRev)} deltaLabel={prevLabel} />
        <Tile label="DirectorRevenue" value={cr(f.dirRev)} colour="#8b5cf6" delta={d(f.dirRev, pf.dirRev)} lowerIsBetter deltaLabel={prevLabel} />
        <Tile label="BrokerAmt" value={cr(f.broker)} colour="#6366f1" delta={d(f.broker, pf.broker)} lowerIsBetter deltaLabel={prevLabel} />
        <Tile label="CoRev − DirectorRevenue − BrokerAmt" value={cr(f.margin)} colour={f.margin < 0 ? "#ef4444" : "#16a34a"} delta={d(f.margin, pf.margin)} deltaLabel={prevLabel} />
        <Tile label="Company expenses" value={cr(f.expense)} sub="excl. Top 4 salary and Comm Paid" colour="#ec4899" delta={d(f.expense, pf.expense)} lowerIsBetter deltaLabel={prevLabel} />
        <Tile label="Company P&L" value={cr(f.companyPl)} colour={f.companyPl < 0 ? "#ef4444" : "#16a34a"} delta={d(f.companyPl, pf.companyPl)} deltaLabel={prevLabel} />
        <Tile label="Top 4 P&L" value={cr(f.topPl)} colour={f.topPl < 0 ? "#ef4444" : "#16a34a"} delta={d(f.topPl, pf.topPl)} deltaLabel={prevLabel} />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="card">
          <h2 className="h2">Company P&amp;L</h2>
          <table className="w-full text-sm">
            <tbody>
              {plLine("CoRev", f.coRev)}
              {plLine("DirectorRevenue", f.dirRev, { less: true })}
              {plLine("BrokerAmt", f.broker, { less: true })}
              {plLine("CoRev − DirectorRevenue − BrokerAmt", f.margin, { strong: true })}
              {headRows.map(([h, v]) => plLine(/salary/i.test(h) ? `${h} (excl. Top 4)` : h, v, { less: true, indent: true }))}
              {plLine("Company expenses", f.expense, { less: true })}
              {plLine("Company P&L", f.companyPl, { strong: true })}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-[var(--muted)]">Bookings by BkgMonth; expenses (ExpType Expense of {director.split("~")[0]}) by ValueDate. Salary of the Top 4 and Comm Paid are in the Top 4 P&amp;L.</p>
        </div>

        <div className="card">
          <h2 className="h2">Top 4 P&amp;L</h2>
          <table className="w-full text-sm">
            <tbody>
              {plLine("Company P&L", f.companyPl, { strong: true })}
              {[...f.top].map(([name, v]) => plLine(`Salary: ${name.split("~")[0]}`, v, { less: true, indent: true }))}
              {plLine("Comm Paid", f.commPaid, { less: true, indent: true })}
              {plLine("Top 4 costs", f.topCost, { less: true })}
              {plLine("Top 4 P&L", f.topPl, { strong: true })}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-[var(--muted)]">Salary Paid to {cfg.top.map((t) => t.split("~")[0]).join(", ")}, and Comm Paid, of Director {director.split("~")[0]}, by ValueDate.</p>
        </div>

        <HBarChart title="Company expenses by Head" rows={headRows.map(([h, v]) => ({ name: h, v }))} note="Excl. Top 4 salary and Comm Paid." />
      </div>

      <div className="card overflow-x-auto">
        <h2 className="h2">Loans by sub-ledger (as of {dmy(toIso)})</h2>
        {!loanRows.length ? <p className="text-sm text-[var(--muted)]">No Loan Taken / Loan Repaid entries.</p> : (
          <table className="w-full min-w-[480px] text-sm">
            <thead className="bg-slate-50 text-xs text-[var(--muted)]">
              <tr><th className="px-2 py-1.5 text-left font-semibold">Sub-ledger (Narration)</th><th className={th}>Loans Taken</th><th className={th}>Loans Repaid</th><th className={th}>Loan Pending</th></tr>
            </thead>
            <tbody>
              {loanRows.map((r) => (
                <tr key={r.name} className="border-t border-[var(--line)]">
                  <td className="px-2 py-1.5">{r.name}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{amt(r.taken)}</td>
                  <td className={`px-2 py-1.5 text-right tabular-nums ${neg(r.repaid)}`}>{amt(r.repaid)}</td>
                  <td className={`px-2 py-1.5 text-right font-semibold tabular-nums ${neg(r.pending)}`}>{amt(r.pending)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-slate-300 font-semibold">
                <td className="px-2 py-1.5">Total</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{amt(loanTot.taken)}</td>
                <td className={`px-2 py-1.5 text-right tabular-nums ${neg(loanTot.repaid)}`}>{amt(loanTot.repaid)}</td>
                <td className={`px-2 py-1.5 text-right tabular-nums ${neg(loanTot.pending)}`}>{amt(loanTot.pending)}</td>
              </tr>
            </tbody>
          </table>
        )}
        <p className="mt-2 text-[11px] text-[var(--muted)]">Sum of SignedGross of every entry paid up to {dmy(toIso)} (repaid shows as minus). Pending = Taken + Repaid.</p>
      </div>

      <div className="card overflow-x-auto">
        <h2 className="h2">Summary of Exp by Head and Mode ({dmy(fromIso)} to {dmy(toIso)})</h2>
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50 text-xs text-[var(--muted)]">
            <tr><th className="px-2 py-1.5 text-left font-semibold">Head</th>{modes.map((m) => <th key={m} className={th}>{m}</th>)}<th className={th}>Total</th></tr>
          </thead>
          {([["Receipts", receipts], ["Payments", payments]] as const).map(([seg, rows]) => (
            <tbody key={seg}>
              <tr className="bg-slate-100"><td colSpan={modes.length + 2} className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-[var(--brand)]">{seg}</td></tr>
              {!rows.length && <tr><td colSpan={modes.length + 2} className="px-2 py-1.5 text-[var(--muted)]">None.</td></tr>}
              {rows.map((x) => (
                <tr key={x.head} className="border-t border-[var(--line)]">
                  <td className="px-2 py-1.5">{x.head}</td>
                  {modes.map((m) => <td key={m} className={`px-2 py-1.5 text-right tabular-nums ${neg(x.r.get(m) ?? 0)}`}>{amt(x.r.get(m) ?? 0)}</td>)}
                  <td className={`px-2 py-1.5 text-right font-semibold tabular-nums ${neg(x.total)}`}>{amt(x.total)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-slate-300 font-semibold">
                <td className="px-2 py-1.5">Total {seg.toLowerCase()}</td>
                {modes.map((m) => <td key={m} className={`px-2 py-1.5 text-right tabular-nums ${neg(colTot(rows, m))}`}>{amt(colTot(rows, m))}</td>)}
                <td className={`px-2 py-1.5 text-right tabular-nums ${neg(colTot(rows))}`}>{amt(colTot(rows))}</td>
              </tr>
            </tbody>
          ))}
          <tbody>
            <tr className="border-t-2 border-slate-400 bg-slate-50 font-semibold">
              <td className="px-2 py-1.5">Net (Receipts − Payments)</td>
              {modes.map((m) => <td key={m} className={`px-2 py-1.5 text-right tabular-nums ${neg(colTot(all, m))}`}>{amt(colTot(all, m))}</td>)}
              <td className={`px-2 py-1.5 text-right tabular-nums ${neg(colTot(all))}`}>{amt(colTot(all))}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-[var(--muted)]">Sum of SignedGross of every Exp entry paid in the period, all Directors. A Head with both receipts and payments is netted and shown under Receipts if the net is a receipt, otherwise under Payments.</p>
      </div>
    </div>
  );
}
