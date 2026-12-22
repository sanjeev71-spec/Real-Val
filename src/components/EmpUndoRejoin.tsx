"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { undoRejoinAction } from "@/app/actions";

type Result = Awaited<ReturnType<typeof undoRejoinAction>>;
const show = (iso: string | null) => (iso ? iso.split("-").reverse().join("-") : "current");

export function EmpUndoRejoin({ emp, exitDate }: { emp: string; exitDate: string }) {
  const code = emp.split("~")[1] ?? "";
  const [exit, setExit] = useState(exitDate);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const run = async (apply: boolean) => {
    if (apply && (!res || !res.ok || !confirm(`Remove the rejoin of ${emp} and set the exit date to ${show(exit)}?`))) return;
    setBusy(true);
    try {
      const r = await undoRejoinAction(code, exit, apply);
      setRes(r);
      if (r.ok && r.applied) router.push(`/emp/${encodeURIComponent(code)}`);
    } catch (e) { setRes({ ok: false, message: (e as Error).message }); } finally { setBusy(false); }
  };

  return (
    <section className="card space-y-3">
      <h2 className="h2">Undo rejoin</h2>
      <p className="text-sm text-[var(--muted)]">
        For a rejoining entered by mistake: removes every history row of <b>{emp}</b> after the break, and sets the exit date of the row before it. The removed rows are kept in the audit log.
        Correct the exit date if needed, click <b>Preview</b>, then <b>Apply</b>.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="ur-exit">Exit date (last working day)</label><input id="ur-exit" type="date" className="input w-48" value={exit} onChange={(e) => { setExit(e.target.value); setRes(null); }} /></div>
        <button type="button" className="btn" disabled={busy} onClick={() => run(false)}>Preview</button>
        <button type="button" className="btn btn-primary" disabled={busy || !res || !res.ok || res.applied || res.blocks.length > 0} onClick={() => run(true)}>Apply</button>
      </div>
      {busy && <p className="text-sm">Working...</p>}
      {res && !res.ok && <p className="text-sm font-semibold text-red-700">{res.message}</p>}
      {res && res.ok && (
        <div className="space-y-2 text-sm">
          <table className="table">
            <thead><tr><th>History row</th><th>Now</th><th>{res.applied ? "Done" : "After"}</th></tr></thead>
            <tbody>
              <tr><td>Stays</td><td>{show(res.keepFrom)} to {show(res.oldExit)}</td><td>{show(res.keepFrom)} to <b>{show(res.newExit)}</b>, Inactive</td></tr>
              {res.removed.map((r) => <tr key={r.from}><td>Rejoin</td><td>{show(r.from)} to {show(r.to)}, head {r.reportingHead}</td><td className="font-semibold text-red-700">Removed</td></tr>)}
            </tbody>
          </table>
          {res.blocks.map((b) => <p key={b} className="font-semibold text-red-700">{b}</p>)}
          {res.notes.map((n) => <p key={n}>{n}</p>)}
        </div>
      )}
    </section>
  );
}
