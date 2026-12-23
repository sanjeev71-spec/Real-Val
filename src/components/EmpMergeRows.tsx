"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mergePeriodsAction } from "@/app/actions";

export interface MergeView { from: string; to: string | null; rows: { from: string; to: string | null }[] }
const show = (iso: string | null) => (iso ? iso.split("-").reverse().join("-") : "current");

export function EmpMergeRows({ emp, groups }: { emp: string; groups: MergeView[] }) {
  const code = emp.split("~")[1] ?? "";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const apply = async () => {
    if (!confirm(`Merge the identical history rows of ${emp}?`)) return;
    setBusy(true);
    setError("");
    try {
      const r = await mergePeriodsAction(code);
      if (r.ok) router.push(`/emp/${encodeURIComponent(code)}`);
      else setError(r.message);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="card space-y-3">
      <h2 className="h2">Merge identical rows</h2>
      <p className="text-sm text-[var(--muted)]">
        These back-to-back history rows of <b>{emp}</b> hold the same details (reporting head, director, designation, shares, salary and so on). Only their dates differ. The removed rows are kept in the audit log.
      </p>
      <table className="table text-sm">
        <thead><tr><th>Now</th><th>After</th></tr></thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.from}>
              <td>{g.rows.map((r) => <div key={r.from}>{show(r.from)} to {show(r.to)}</div>)}</td>
              <td><b>{show(g.from)} to {show(g.to)}</b>, one row</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={apply}>Merge</button>
      {busy && <p className="text-sm">Working...</p>}
      {error && <p className="text-sm font-semibold text-red-700">{error}</p>}
    </section>
  );
}
