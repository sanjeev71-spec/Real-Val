"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { renameEmployeeAction } from "@/app/actions";
import { COMPANY } from "@/lib/company";

type Result = Awaited<ReturnType<typeof renameEmployeeAction>>;

export function EmpRename({ emp }: { emp: string }) {
  const [oldName, oldCode] = [emp.split("~")[0], emp.split("~")[1] ?? ""];
  const [name, setName] = useState(oldName);
  const [code, setCode] = useState(oldCode);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const preview = async () => {
    setBusy(true);
    try { setRes(await renameEmployeeAction(oldCode, name, code, false)); } finally { setBusy(false); }
  };
  const apply = async () => {
    if (!res || !res.ok) return;
    if (!confirm(`Change ${res.from} to ${res.to} everywhere listed?`)) return;
    setBusy(true);
    try {
      const r = await renameEmployeeAction(oldCode, name, code, true);
      setRes(r);
      if (r.ok && r.applied) router.push(`/emp/${encodeURIComponent(code.trim())}`);
    } finally { setBusy(false); }
  };
  const blocked = !!res && res.ok && res.counts.some((c) => c.place.startsWith("Emp changes waiting"));

  return (
    <section className="card space-y-3">
      <h2 className="h2">Change code / name</h2>
      <p className="text-sm text-[var(--muted)]">
        Changes <b>{emp}</b> everywhere it is stored: Emp (own rows, Reporting head and Director of others), Bkg, {COMPANY.form} submissions, Exp entries and drafts, user logins, override rules, Projection and the booking movement history.
        Click <b>Preview</b> to see what will change, then <b>Apply</b>. Everything changes together, or nothing does.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="rn-name">Name</label><input id="rn-name" className="input w-64" value={name} onChange={(e) => { setName(e.target.value); setRes(null); }} /></div>
        <div><label className="label" htmlFor="rn-code">Code</label><input id="rn-code" className="input w-40" value={code} onChange={(e) => { setCode(e.target.value); setRes(null); }} /></div>
        <button type="button" className="btn" disabled={busy} onClick={preview}>Preview</button>
        <button type="button" className="btn btn-primary" disabled={busy || !res || !res.ok || res.applied || blocked} onClick={apply}>Apply</button>
      </div>
      {busy && <p className="text-sm">Working...</p>}
      {res && !res.ok && <p className="text-sm font-semibold text-red-700">{res.message}</p>}
      {res && res.ok && (
        <div className="space-y-2">
          <p className="text-sm"><b>{res.from}</b> → <b>{res.to}</b>{res.applied ? " — done." : ""}</p>
          <table className="table text-sm">
            <thead><tr><th>Where</th><th className="text-right">Rows {res.applied ? "changed" : "to change"}</th></tr></thead>
            <tbody>
              {res.counts.map((c) => <tr key={c.place} className={c.place.startsWith("Emp changes waiting") ? "text-red-700" : ""}><td>{c.place}</td><td className="text-right">{c.rows}</td></tr>)}
              {!res.counts.length && <tr><td colSpan={2} className="text-[var(--muted)]">Only the Emp rows will change.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
