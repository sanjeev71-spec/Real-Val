import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { computedBookings } from "@/lib/data";
import { fmtNum } from "@/lib/format";
import { projectReceivables } from "@/lib/projectReceivables";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function ProjectReceivablesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(["master", "admin"]);
  const q = await searchParams;
  const filter = { project: q.project ?? "", builder: q.builder ?? "" };
  const r = projectReceivables(await computedBookings(), filter);
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <h1 className="h1">Project Receivables</h1>
          <p className="text-sm text-[var(--muted)]">Live and Not Live bookings of the chosen project / builder. No of Bookings counts the bookings having an amount in that row.</p>
        </div>
        <a className="btn ml-auto" href={`/api/export/project-receivables${qs ? `?${qs}` : ""}`}>Download Excel</a>
      </div>

      <form method="get" className="card flex flex-wrap items-end gap-3 py-3">
        <div><label className="label" htmlFor="project">Project</label>
          <select id="project" name="project" className="input" defaultValue={filter.project}><option value="">All</option>{r.options.projects.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div><label className="label" htmlFor="builder">Builder</label>
          <select id="builder" name="builder" className="input" defaultValue={filter.builder}><option value="">All</option>{r.options.builders.map((x) => <option key={x}>{x}</option>)}</select></div>
        <button className="btn btn-primary">Search</button>
        {qs && <Link className="btn" href="/reports/project-receivables">Clear search</Link>}
        <span className="text-sm text-[var(--muted)]">{fmtNum(r.rows.length)} booking(s): Live {fmtNum(r.live)}, Not Live {fmtNum(r.notLive)}</span>
      </form>

      <div className="tablewrap max-w-xl">
        <table className="table">
          <thead><tr><th>Particulars</th><th className="text-right">No of Bookings</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {r.lines.map((l) => (
              <tr key={l.field}>
                <td>{l.field}</td>
                <td className="text-right tabular-nums">{fmtNum(l.count)}</td>
                <td className="text-right tabular-nums">{fmtNum(Math.round(l.amount))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
