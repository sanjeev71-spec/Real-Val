import { Fragment } from "react";
import { requireUser } from "@/lib/auth";
import { BR_COLUMNS, builderReceivable, type BrTotals } from "@/lib/builderReceivable";
import { fmtNum } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const num = (v: number) => (Math.abs(v) < 0.5 ? "-" : fmtNum(Math.round(v)));
const TOTAL = "bg-slate-100 font-bold [&>td]:border-y-2 [&>td]:border-slate-800";

export default async function BuilderReceivablePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(["master", "admin"]);
  const q = await searchParams;
  const r = await builderReceivable(q);
  const qs = new URLSearchParams(Object.entries({ builder: q.builder, project: q.project, director: q.director, show: q.show }).filter(([, v]) => v) as [string, string][]).toString();
  const cells = (t: BrTotals, bold = false) => BR_COLUMNS.map(([k]) => <td key={k} className={`text-right tabular-nums ${bold ? "" : k === "pend" && t[k] > 0.5 ? "font-semibold text-red-700" : ""}`}>{num(t[k])}</td>);

  return (
    <div className="annexure space-y-4">
      <div className="no-print flex flex-wrap items-start gap-3">
        <div>
          <h1 className="h1">Builder receivable</h1>
          <p className="text-sm text-[var(--muted)]">
            Commission / brokerage earned from each builder on Live and Not Live bookings, what has been received and what is still due: <b>Builder → Project → Booking</b>.
            <b> Earned</b> is the revenue that has become payable on the RA basis; <b>Pending due</b> = Earned − what has come in (Client money, Brokerage, NOC and Billing receipts, less Builder paid, which is shown as a positive amount);
            <b> Future due</b> is the rest, payable as RA moves up; <b>Billed outstanding</b> = billed to the builder (net of GST / TDS) and not yet paid. Cancelled bookings are left out.
          </p>
        </div>
        <a className="btn ml-auto" href={`/api/export/builder-receivable${qs ? `?${qs}` : ""}`}>Download Excel</a>
      </div>

      <form method="get" className="no-print card flex flex-wrap items-end gap-3 py-3">
        <div><label className="label" htmlFor="builder">Builder</label>
          <select id="builder" name="builder" className="input" defaultValue={q.builder ?? ""}><option value="">All</option>{r.options.builders.map((b) => <option key={b}>{b}</option>)}</select></div>
        <div><label className="label" htmlFor="project">Project</label>
          <select id="project" name="project" className="input" defaultValue={q.project ?? ""}><option value="">All</option>{r.options.projects.map((b) => <option key={b}>{b}</option>)}</select></div>
        <div><label className="label" htmlFor="director">Director</label>
          <select id="director" name="director" className="input" defaultValue={q.director ?? ""}><option value="">All</option>{r.options.directors.map((b) => <option key={b} value={b}>{b.split("~")[0]}</option>)}</select></div>
        <div><label className="label" htmlFor="show">Show</label>
          <select id="show" name="show" className="input" defaultValue={q.show ?? "pending"}><option value="pending">Only bookings with something due</option><option value="all">All Live / Not Live bookings</option></select></div>
        <button className="btn btn-primary">Apply</button>
        <span className="text-sm text-[var(--muted)]">{r.count} booking(s) · pending due ₹{num(r.total.pend)}</span>
      </form>

      {r.count === 0 ? <div className="card text-sm text-[var(--muted)]">Nothing to show for this selection.</div> : (
        <div className="tablewrap overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Builder / Project / Booking</th><th>Client</th><th>Unit</th><th>Director</th><th>Status</th><th>RC / RA</th><th className="text-right">RA %</th>{BR_COLUMNS.map(([k, h]) => <th key={k} className="text-right">{h}</th>)}</tr>
            </thead>
            <tbody>
              {r.builders.map((b) => (
                <Fragment key={b.name}>
                  <tr className="bg-slate-200 font-bold"><td colSpan={7}>{b.name}</td>{cells(b.tot, true)}</tr>
                  {b.projects.map((p) => (
                    <Fragment key={p.name}>
                      <tr className="bg-slate-50 font-semibold"><td colSpan={7} className="pl-5">{p.name}</td>{cells(p.tot, true)}</tr>
                      {p.rows.map((x) => (
                        <tr key={x.bkgId + x.unit}>
                          <td className="pl-9">{x.bkgId}</td><td>{x.client}</td><td>{x.unit}</td><td>{x.director}</td>
                          <td className={x.status === "Not Live" ? "text-violet-700" : ""}>{x.status}</td><td>{x.rcra}</td><td className="text-right">{x.raPct ? `${Math.round(x.raPct * 100)}%` : ""}</td>
                          {cells(x)}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                  <tr className={TOTAL}><td colSpan={7}>Total {b.name}</td>{cells(b.tot, true)}</tr>
                </Fragment>
              ))}
              <tr className={TOTAL}><td colSpan={7}>GRAND TOTAL</td>{cells(r.total, true)}</tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
