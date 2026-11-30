import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { canUploadEmp } from "@/lib/company";
import { EMP_FILTER_KEYS, LOS, STATUSES, filterEmployees, isActive, losText, type EmpFilter, type EmpRowCalc } from "@/lib/empFilter";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function EmpList({ searchParams }: { searchParams: Promise<EmpFilter> }) {
  const user = await requireUser(["hr", "master"]);
  const p = await searchParams;
  const { pool, shown, service, status } = await filterEmployees(p);
  // dropdown choices come from the people of the chosen status
  const opts = (f: (r: EmpRowCalc) => unknown) => [...new Set(pool.map((r) => String(f(r) ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const box = "flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]";
  const inp = "input font-normal normal-case tracking-normal text-[var(--fg)]";
  const pick = (name: keyof EmpFilter, label: string, list: readonly string[], all = true, value = p[name] ?? "") => (
    <label className={box}>{label}
      <select name={name} defaultValue={value} className={`${inp} min-w-36`}>
        {all && <option value="">All</option>}
        {list.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
  // the same filters, for the download link
  const qs = new URLSearchParams();
  for (const k of EMP_FILTER_KEYS) if (k !== "status" && p[k]) qs.set(k, p[k]!);
  qs.set("status", status);
  const filtered = EMP_FILTER_KEYS.some((k) => p[k]) || !!p.all;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1">Employees (Emp)</h1>
        <span className="text-sm text-[var(--muted)]">{shown.length} shown</span>
        <a className="btn ml-auto" href={`/api/export/emp?${qs}`} title="The employees shown below, one row each (their latest period), in the Emp download layout">Download filtered list (.xlsx)</a>
        <a className="btn" href="/api/export/emp" title="Every employee with every history period">Download Emp (.xlsx)</a>
        {canUploadEmp(user.role) && <Link className="btn" href="/bulk/emp">Upload Emp (template)</Link>}
        <Link className="btn btn-primary" href="/emp/new">+ New employee</Link>
      </div>
      <form className="card flex flex-wrap items-end gap-3">
        <label className={box}>Employee
          <input name="emp" defaultValue={p.emp ?? ""} className={`${inp} w-52`} placeholder="Name or code" />
        </label>
        {pick("status", "Status", STATUSES, false, status)}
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
        <button className="btn btn-primary">Search</button>
        {filtered && <Link className="btn" href="/emp">Clear</Link>}
      </form>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Employee</th><th>Status</th><th>Reporting head</th><th>Director</th><th>Branch</th><th>Type</th><th>Gender</th><th>Designation</th><th>RevShare</th><th>ExpShare</th><th>DOJ</th><th>Service</th><th>Since</th><th>Left on</th></tr></thead>
          <tbody>
            {shown.map((r) => {
              const m = service(r);
              return (
                <tr key={r.id}>
                  <td><Link className="text-[var(--brand)] underline" href={`/emp/${encodeURIComponent(r.emp.split("~")[1] ?? "")}`}>{r.emp}</Link></td>
                  <td className={isActive(r) ? "" : "text-red-600"}>{isActive(r) ? "Active" : "Inactive"}</td>
                  <td>{r.reportingHead}</td>
                  <td>{r.calc.director}</td>
                  <td>{r.branch}</td>
                  <td>{r.type}</td>
                  <td>{r.gender}</td>
                  <td>{r.designation}</td>
                  <td>{r.revShare ?? ""}</td>
                  <td>{r.expShare ?? ""}</td>
                  <td>{fmtDate(r.doj)}</td>
                  <td className="whitespace-nowrap">{m === null ? "" : losText(m)}</td>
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
