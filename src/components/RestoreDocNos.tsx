"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { restoreDocNosAction } from "@/app/actions";
import type { RestoreRow } from "@/lib/restoreDocNo";

export function RestoreDocNos({ rows }: { rows: (RestoreRow & { payDate: string; gross: number | null; narration: string })[] }) {
  const router = useRouter();
  const can = rows.filter((r) => !r.problem).map((r) => r.id);
  const [ticked, setTicked] = useState<number[]>(can);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const chosen = ticked.filter((id) => can.includes(id));

  function restore() {
    if (!confirm(`Put back the old DocNo on ${chosen.length} entries?`)) return;
    setMsg(null);
    start(async () => {
      const r = await restoreDocNosAction(chosen);
      setMsg(r.ok ? { ok: true, text: `Old DocNo restored on ${chosen.length} entries.` } : { ok: false, text: r.message ?? "Could not restore" });
      if (r.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending || !chosen.length} onClick={restore}>{pending ? "Restoring…" : `Restore ${chosen.length} DocNo${chosen.length === 1 ? "" : "s"}`}</button>
        {msg && <span className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</span>}
      </div>
      <div className="tablewrap">
        <table className="table">
          <thead><tr><th></th><th>DocNo now</th><th>Old DocNo</th><th>Document</th><th>Pay date</th><th className="text-right">Gross</th><th>Narration</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><input type="checkbox" aria-label={`Restore ${r.old}`} disabled={!!r.problem} checked={chosen.includes(r.id)} onChange={(e) => setTicked((t) => (e.target.checked ? [...t, r.id] : t.filter((x) => x !== r.id)))} /></td>
                <td>{r.now}</td><td className="font-semibold">{r.old}</td><td>{r.docBase}</td><td>{r.payDate}</td>
                <td className="text-right">{r.gross?.toLocaleString("en-IN")}</td>
                <td><span className="cell-trunc max-w-[18rem]" title={r.narration}>{r.narration}</span></td>
                <td className="text-xs text-red-700">{r.problem}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="py-6 text-center text-[var(--muted)]">No entry is waiting for its old DocNo.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
