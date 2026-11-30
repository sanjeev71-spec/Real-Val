import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { canUploadEmp } from "@/lib/company";
import { currentPeriods, employeesWithCalc, todayIso } from "@/lib/data";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Q = { emp?: string; dir?: string; rh?: string; branch?: string; type?: string; gender?: string; dojFrom?: string; dojTo?: string; los?: string; all?: string };

/** Length of service bands, in months (from DOJ to the exit date, or today). */
const LOS: { key: string; label: string; min: number; max: number }[] = [
  { key: "0-3", label: "Under 3 months", min: 0, max: 3 },
  { key: "3-6", label: "3 to 6 months", min: 3, max: 6 },
  { key: "6-12", label: "6 to 12 months", min: 6, max: 12 },
  { key: "12-24", label: "1 to 2 years", min: 12, max: 24 },
  { key: "24-60", label: "2 to 5 years", min: 24, max: 60 },
  { key: "60+", label: "5 years and more", min: 60, max: Infinity },
];

/** Whole months between two ISO dates. */
function monthsBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split("-").map(Number), [y2, m2, d2] = b.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}
const losText = (m: number) => (m < 12 ? `${m} m` : `${Math.floor(m / 12)} y ${m % 12} m`);

export default async function EmpList({ searchParams }: { searchParams: Promise<Q> }) {
  const user = await requireUser(["hr", "master"]);
  const p = await searchParams;
  const rows = currentPeriods(await employeesWithCalc());
  const today = todayIso();
  const pool = rows.filter((r) => p.all || r.changeDateTo === null);
  const service = (r: (typeof rows)[number]) => (r.doj ? monthsBetween(String(r.doj), String(r.changeDateTo ?? today)) : null);
  const lc = (x: unknown) => String(x ?? "").trim().toLowerCase();
  const same = (x: unknown, v?: string) => !v || lc(x) === lc(v);
  const band = LOS.find((b) => b.key === p.los);
  const n = lc(p.emp);
  const shown = pool.filter((r) => {
    if (n && !lc(r.emp).includes(n)) return false;
    if (!same(r.calc.director, p.dir) || !same(r.reportingHead, p.rh) || !same(r.branch, p.branch) || !same(r.type, p.type) || !same(r.gender, p.gender)) return false;
    if ((p.dojFrom || p.dojTo) && !r.doj) return false;
    if (p.dojFrom && String(r.doj) < p.dojFrom) return false;
    if (p.dojTo && String(r.doj) > p.dojTo) return false;
    if (band) { const m = service(r); if (m === null || m < band.min || m >= band.max) return false; }
    return true;
  });
  // dropdown choices come from the people in view (current, or everyone when "include people who left" is ticked)
  const opts = (f: (r: (typeof rows)[number]) => unknown) => [...new Set(pool.map((r) => String(f(r) ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const pick = (name: keyof Q, label: string, list: string[]) => (
    <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{label}
      <select name={name} defaultValue={p[name] ?? ""} className="input min-w-36 font-normal normal-case tracking-normal text-[var(--fg)]">
        <option value="">All</option>
        {list.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
  const box = "flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]";
  const inp = "input font-normal normal-case tracking-normal text-[var(--fg)]";
  const filtered = ["emp", "dir", "rh", "branch", "type", "gender", "dojFrom", "dojTo", "los"].some((k) => p[k as keyof Q]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1">Employees (Emp)</h1>
        <span className="text-sm text-[var(--muted)]">{shown.length} shown</span>
        <a className="btn ml-auto" href="/api/export/emp">Download Emp (.xlsx)</a>
        {canUploadEmp(user.role) && <Link className="btn" href="/bulk/emp">Upload Emp (template)</Link>}
        <Link className="btn btn-primary" href="/emp/new">+ New employee</Link>
      </div>
      <form className="card flex flex-wrap items-end gap-3">
        <label className={box}>Employee
          <input name="emp" defaultValue={p.emp ?? ""} className={`${inp} w-52`} placeholder="Name or code" />
        </label>
        {pick("dir", "Director", opts((r) => r.calc.director))}
        {pick("rh", "Reporting to", opts((r) => r.reportingHead))}
        {pick("branch", "Branch", opts((r) => r.branch))}
        {pick("type", "EmpType", opts((r) => r.type))}
        {pick("gender", "Gender", opts((r) => r.gender))}
        <label className={box}>DOJ from<input type="date" name="dojFrom" defaultValue={p.dojFrom ?? ""} className={inp} /></label>
        <label className={box}>DOJ to<input type="date" name="dojTo" defaultValue={p.dojTo ?? ""} className={inp} /></label>
        <label className={box}>Length of service
          <select name="los" defaultValue={p.los ?? ""} className={`${inp} min-w-40`}>
            <option value="">All</option>
            {LOS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1 self-center text-sm"><input type="checkbox" name="all" value="1" defaultChecked={!!p.all} /> include people who left</label>
        <button className="btn btn-primary">Search</button>
        {(filtered || p.all) && <Link className="btn" href="/emp">Clear</Link>}
      </form>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Employee</th><th>Reporting head</th><th>Director</th><th>Branch</th><th>Type</th><th>Gender</th><th>Designation</th><th>RevShare</th><th>ExpShare</th><th>DOJ</th><th>Service</th><th>Since</th><th>Left on</th></tr></thead>
          <tbody>
            {shown.map((r) => {
              const m = service(r);
              return (
                <tr key={r.id}>
                  <td><Link className="text-[var(--brand)] underline" href={`/emp/${encodeURIComponent(r.emp.split("~")[1] ?? "")}`}>{r.emp}</Link></td>
                  <td>{r.reportingHead}</td>
                  <td>{r.calc.director}</td>
                  <td>{r.branch}</td>
                  <td>{r.type}</td>
                  <td>{r.gender}</td>
                  <td>{r.designation}</td>
                  <td>{r.revShare ?? ""}</td>
                  <td>{r.expShare ?? ""}</td>
                  <td>{fmtDate(r.doj)}</td>
                  <td className="whitespace-nowrap">{m === null ? "" : losText(Math.max(0, m))}</td>
                  <td>{fmtDate(r.changeDateFrom)}</td>
                  <td>{fmtDate(r.changeDateTo)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
