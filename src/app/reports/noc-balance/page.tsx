import { Fragment } from "react";
import { requireUser } from "@/lib/auth";
import { expWithCalc } from "@/lib/data";
import { stampDate } from "@/lib/excelExport";
import { fmtNum } from "@/lib/format";
import { nocBalance, type NocItem, type NocSums } from "@/lib/nocBalance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const num = (v: number) => (Math.abs(v) < 0.5 ? "-" : v < 0 ? `(${fmtNum(Math.round(-v))})` : fmtNum(Math.round(v)));
const dmy = (v: string) => (v ? v.slice(0, 10).split("-").reverse().join("-") : "");
const R = "text-right tabular-nums";
const clients = (i: NocItem) => (i.clients.length > 2 ? `${i.clients.slice(0, 2).join(", ")} +${i.clients.length - 2} more` : i.clients.join(", "));
// the Exp list filtered to this NOC's lines (a WIP / Missing item without a number is per booking)
const expLink = (i: NocItem) => (i.key.includes("|") && i.bkgIds[0] ? `/exp?bkg=${encodeURIComponent(i.bkgIds[0])}&mode=NOC` : `/exp?doc=${encodeURIComponent(i.nocNo)}`);

function Sums({ s }: { s: NocSums }) {
  const bal = (v: number) => <td className={`${R} font-semibold ${v <= -0.5 ? "text-red-700" : ""}`}>{num(v)}</td>;
  return (
    <>
      <td className={R}>{num(s.brokerage)}</td><td className={R}>{num(s.deposit)}</td><td className={R}>{num(s.adjusted)}</td><td className={R}>{num(s.other)}</td>
      {bal(s.noc)}{bal(s.wip)}
    </>
  );
}

export default async function NocBalancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(["master", "admin"]);
  const q = await searchParams;
  const r = nocBalance(await expWithCalc(), q, stampDate());
  const qs = new URLSearchParams(Object.entries({ builder: q.builder, project: q.project, show: q.show }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div className="annexure space-y-4">
      <div className="no-print flex flex-wrap items-start gap-3">
        <div>
          <h1 className="h1">NOC balance</h1>
          <p className="text-sm text-[var(--muted)]">
            NOC No is taken from <b>Bill No</b> (where blank, from the Doc No). Received is shown as is, amounts used or paid in brackets; a balance in brackets means more
            was used than received. NOCs with nothing pending are not shown. <b>WIP</b> and <b>Missing</b> lines without a NOC No are netted per booking. All amounts are Gross.
          </p>
        </div>
        <a className="btn ml-auto" href={`/api/export/noc-balance${qs ? `?${qs}` : ""}`}>Download Excel</a>
      </div>

      <form method="get" className="no-print card flex flex-wrap items-end gap-3 py-3">
        <div><label className="label" htmlFor="builder">Builder</label>
          <select id="builder" name="builder" className="input" defaultValue={q.builder ?? ""}><option value="">All</option>{r.options.builders.map((b) => <option key={b}>{b}</option>)}</select></div>
        <div><label className="label" htmlFor="project">Project</label>
          <select id="project" name="project" className="input" defaultValue={q.project ?? ""}><option value="">All</option>{r.options.projects.map((b) => <option key={b}>{b}</option>)}</select></div>
        <div><label className="label" htmlFor="show">Show</label>
          <select id="show" name="show" className="input" defaultValue={q.show ?? "open"}>
            <option value="open">NOC and WIP</option><option value="noc">Actual NOCs only</option><option value="wip">WIP only</option><option value="missing">Missing / no NOC No</option>
          </select></div>
        <button className="btn btn-primary">Apply</button>
        <span className="text-sm text-[var(--muted)]">{r.count} pending · NOC ₹{num(r.total.noc)} · WIP ₹{num(r.total.wip)}</span>
      </form>

      {r.projects.length === 0 ? <div className="card text-sm text-[var(--muted)]">Nothing to show for this selection.</div> : (
        <div className="tablewrap overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Project / NOC No</th><th>First date</th><th className="text-right">Age (days)</th><th>Client</th><th className="text-right">Brokerage Recd</th><th className="text-right">Builder Deposit</th><th className="text-right">Cost Adjusted</th><th className="text-right">Other heads</th><th className="text-right">NOC balance</th><th className="text-right">WIP balance</th></tr>
            </thead>
            <tbody>
              {r.projects.map((p) => (
                <Fragment key={p.project}>
                  <tr className="bg-slate-200 font-bold"><td colSpan={10}>{p.project}{p.builder ? <span className="font-normal text-[var(--muted)]"> · {p.builder}</span> : null}</td></tr>
                  {p.nocs.map((i) => (
                    <tr key={i.key}>
                      <td className="pl-6"><a className="underline" href={expLink(i)}>{i.nocNo}</a>{i.note ? <span className="text-xs text-[var(--muted)]"> ({i.note})</span> : null}</td>
                      <td>{dmy(i.date)}</td><td className={R}>{i.age}</td><td>{clients(i)}</td><Sums s={i} />
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-bold [&>td]:border-b-2 [&>td]:border-slate-800"><td colSpan={4}>Total {p.project} ({p.nocs.length})</td><Sums s={p} /></tr>
                </Fragment>
              ))}
              <tr className="bg-amber-100 font-bold"><td colSpan={4}>TOTAL ({r.count})</td><Sums s={r.total} /></tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
