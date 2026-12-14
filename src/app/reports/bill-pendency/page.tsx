import { Fragment } from "react";
import { requireUser } from "@/lib/auth";
import { billPendency, type BpEntry } from "@/lib/billPendency";
import { expWithCalc } from "@/lib/data";
import { stampDate } from "@/lib/excelExport";
import { fmtNum } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const num = (v: number) => (Math.abs(v) < 0.5 ? "-" : fmtNum(Math.round(v)));
const dmy = (v: string) => (v ? v.slice(0, 10).split("-").reverse().join("-") : "");
const R = "text-right tabular-nums";

function Entries({ title, rows, extra }: { title: string; rows: (BpEntry & { head?: string })[]; extra?: boolean }) {
  if (!rows.length) return null;
  return (
    <details className="card">
      <summary className="cursor-pointer font-semibold">{title} ({rows.length}) · ₹{num(rows.reduce((a, r) => a + r.amount, 0))}</summary>
      <div className="tablewrap mt-3 overflow-x-auto">
        <table className="table">
          <thead><tr><th>DocNo</th><th>Pay date</th>{extra ? <th>Head</th> : null}<th>Mode</th><th>Bill No</th><th>Project</th><th>Narration</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}><td>{r.docNo}</td><td>{dmy(r.date)}</td>{extra ? <td>{r.head}</td> : null}<td>{r.mode}</td><td>{r.billNo}</td><td>{r.project}</td><td>{r.narration}</td><td className={R}>{num(r.amount)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export default async function BillPendencyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(["master", "admin"]);
  const q = await searchParams;
  const r = billPendency(await expWithCalc(), q, stampDate());
  const qs = new URLSearchParams(Object.entries({ builder: q.builder, project: q.project, show: q.show }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div className="annexure space-y-4">
      <div className="no-print flex flex-wrap items-start gap-3">
        <div>
          <h1 className="h1">Bill pendency</h1>
          <p className="text-sm text-[var(--muted)]">
            Bills raised (head <b>Brokerage Recd</b>, Mode <b>Billing</b>) against receipts under head <b>Billed and Recd</b>, matched by <b>Bill No</b>.
            A receipt without a matching Bill No is <b>on account</b> of its project and is deducted from that project's outstanding. All amounts are Gross + GST − TDS.
          </p>
        </div>
        <a className="btn ml-auto" href={`/api/export/bill-pendency${qs ? `?${qs}` : ""}`}>Download Excel</a>
      </div>

      <form method="get" className="no-print card flex flex-wrap items-end gap-3 py-3">
        <div><label className="label" htmlFor="builder">Builder</label>
          <select id="builder" name="builder" className="input" defaultValue={q.builder ?? ""}><option value="">All</option>{r.options.builders.map((b) => <option key={b}>{b}</option>)}</select></div>
        <div><label className="label" htmlFor="project">Project</label>
          <select id="project" name="project" className="input" defaultValue={q.project ?? ""}><option value="">All</option>{r.options.projects.map((b) => <option key={b}>{b}</option>)}</select></div>
        <div><label className="label" htmlFor="show">Show</label>
          <select id="show" name="show" className="input" defaultValue={q.show ?? "pending"}><option value="pending">Only pending</option><option value="all">All bills</option></select></div>
        <button className="btn btn-primary">Apply</button>
        <span className="text-sm text-[var(--muted)]">{r.projects.length} project(s) · net outstanding ₹{num(r.total.net)}</span>
      </form>

      {r.projects.length === 0 ? <div className="card text-sm text-[var(--muted)]">Nothing to show for this selection.</div> : (
        <div className="tablewrap overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Project / Bill No</th><th>Bill date</th><th className="text-right">Age (days)</th><th>Client</th><th>BkgID</th><th>Director</th><th className="text-right">Billed</th><th className="text-right">Received</th><th className="text-right">Outstanding</th></tr>
            </thead>
            <tbody>
              {r.projects.map((p) => (
                <Fragment key={p.project}>
                  <tr className="bg-slate-200 font-bold"><td colSpan={9}>{p.project}{p.builder ? <span className="font-normal text-[var(--muted)]"> · {p.builder}</span> : null}</td></tr>
                  {p.bills.map((b) => (
                    <tr key={b.key}>
                      <td className="pl-6">{b.billNo}{b.note ? <span className="text-xs text-[var(--muted)]"> ({b.note})</span> : null}</td><td>{dmy(b.date)}</td><td className={R}>{b.age}</td>
                      <td>{b.client}</td><td>{b.bkgIds}</td><td>{b.director}</td><td className={R}>{num(b.billed)}</td><td className={R}>{num(b.received)}</td>
                      <td className={`${R} ${b.balance > 0.5 ? "font-semibold text-red-700" : ""}`}>{num(b.balance)}</td>
                    </tr>
                  ))}
                  <tr className="font-semibold"><td colSpan={6} className="pl-6">Bills of {p.project}</td><td className={R}>{num(p.billed)}</td><td className={R}>{num(p.received)}</td><td className={R}>{num(p.outstanding)}</td></tr>
                  {Math.abs(p.onAccount) >= 0.5 ? <tr><td colSpan={8} className="pl-6">Less: received on account ({p.onAccountRows.length} {p.onAccountRows.length === 1 ? "entry" : "entries"})</td><td className={R}>{num(-p.onAccount)}</td></tr> : null}
                  <tr className="bg-slate-100 font-bold [&>td]:border-b-2 [&>td]:border-slate-800"><td colSpan={8}>Net outstanding {p.project}</td><td className={R}>{num(p.net)}</td></tr>
                </Fragment>
              ))}
              <tr className="bg-slate-100 font-bold"><td colSpan={6}>TOTAL BILLS</td><td className={R}>{num(r.total.billed)}</td><td className={R}>{num(r.total.received)}</td><td className={R}>{num(r.total.outstanding)}</td></tr>
              <tr className="font-bold"><td colSpan={8}>Less: received on account</td><td className={R}>{num(-r.total.onAccount)}</td></tr>
              <tr className="bg-amber-100 font-bold"><td colSpan={8}>NET OUTSTANDING</td><td className={R}>{num(r.total.net)}</td></tr>
            </tbody>
          </table>
        </div>
      )}

      <Entries title="Received on account" rows={r.projects.flatMap((p) => p.onAccountRows)} />
      <Entries title="Billed and Recd without Bill No or Project (not deducted)" rows={r.unadjusted} />
      <Entries title="Bill No entered under another head (not counted as received)" rows={r.otherHead} extra />
    </div>
  );
}
