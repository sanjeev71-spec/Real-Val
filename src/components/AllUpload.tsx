"use client";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { tooLarge } from "@/lib/uploadLimit";
import { allUploadCheckAction, allUploadCommitAction, type AllCommitResult, type AllSheetResult } from "@/app/actions";

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
const PILL: Record<string, string> = {
  new: "bg-emerald-50 text-emerald-700", New: "bg-emerald-50 text-emerald-700", changed: "bg-amber-100 text-amber-800", Change: "bg-amber-100 text-amber-800",
  Correct: "bg-sky-100 text-sky-800", Exit: "bg-rose-100 text-rose-800", Rejoin: "bg-violet-100 text-violet-800", unchanged: "bg-slate-100 text-slate-600",
};

export function AllUpload() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [inc, setInc] = useState({ Emp: true, Bkg: true, Exp: true });
  const [allowAdd, setAllowAdd] = useState(true);
  const [allowUpdate, setAllowUpdate] = useState(true);
  const [sheets, setSheets] = useState<AllSheetResult[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState<AllCommitResult["done"] | null>(null);
  const [pending, start] = useTransition();
  const [slim, setSlim] = useState<File | null>(null); // the trimmed copy sent instead of a file over the hosting limit
  const [note, setNote] = useState<string | null>(null);
  const [trimming, setTrimming] = useState(false);

  /** The file is prepared here in the browser: values only, without the rows a filter has hidden, and no more rows than the upload reads (500 a sheet). */
  const choose = async () => {
    reset(); setSlim(null); setNote(null);
    const f = fileRef.current?.files?.[0];
    if (!f) return;
    setTrimming(true);
    try {
      const { slimWorkbook } = await import("@/lib/slimUpload");
      const r = await slimWorkbook(await f.arrayBuffer());
      const small = new File([r.data as BlobPart], f.name, { type: f.type });
      setSlim(small);
      const sheets = Object.keys(r.rows).map((k) => `${k}: ${r.found[k] > r.rows[k] ? `the first ${r.rows[k]} of ${r.found[k]} rows` : `${r.rows[k]} row(s)`}`).join(" · ");
      const over = Object.keys(r.rows).some((k) => r.found[k] > r.rows[k]);
      const hid = Object.entries(r.hidden).filter(([, n]) => n > 0).map(([k, n]) => `${k}: ${n}`).join(", ");
      setNote(`${f.name} (${(f.size / 1_000_000).toFixed(1)} MB) was prepared here before sending (${(small.size / 1_000_000).toFixed(2)} MB): formatting and empty rows are left out${hid ? `, and so are the rows your filter hides (${hid})` : ""}. Sent — ${sheets}.${over ? " One upload reads at most 500 rows per sheet: filter or delete down to the rows you want to upload, or upload the rest in another file." : ""}`);
    } catch (e) { setMsg(e instanceof Error ? e.message : "The file could not be read"); }
    setTrimming(false);
  };

  const form = () => {
    const fd = new FormData();
    const f = slim ?? fileRef.current?.files?.[0];
    if (f) fd.append("file", f);
    fd.append("includeEmp", inc.Emp ? "1" : "0");
    fd.append("includeBkg", inc.Bkg ? "1" : "0");
    fd.append("includeExp", inc.Exp ? "1" : "0");
    fd.append("allowAdd", allowAdd ? "1" : "0");
    fd.append("allowUpdate", allowUpdate ? "1" : "0");
    return fd;
  };
  const reset = () => { setSheets(null); setDone(null); setMsg(null); };
  /** Runs an upload call, showing a message (not a crashed page) when the file is too large or the call fails. */
  const send = (call: () => Promise<void>, failed: string) => {
    const f = slim ?? fileRef.current?.files?.[0];
    const big = f && tooLarge(f);
    if (big) { reset(); setMsg(big); return; }
    start(async () => {
      try { await call(); } catch (e) { unstable_rethrow(e); setSheets(null); setMsg(failed); }
    });
  };
  const active = sheets?.filter((s) => s.included) ?? [];
  const bad = active.some((s) => s.badRows > 0);
  const todo = active.reduce((n, s) => n + s.todo, 0);

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept=".xlsx" className="text-sm" onChange={choose} />
          {trimming && <span className="text-sm text-[var(--muted)]">Preparing the file… (a large file can take about half a minute)</span>}
        </div>
        {note && <p className="text-sm text-amber-800">{note}</p>}
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="font-semibold">Sheets to apply:</span>
          {(["Emp", "Bkg", "Exp"] as const).map((k) => (
            <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={inc[k]} onChange={(e) => { setInc({ ...inc, [k]: e.target.checked }); reset(); }} /> {k}</label>
          ))}
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={allowUpdate} onChange={(e) => { setAllowUpdate(e.target.checked); reset(); }} /> May change existing Bkg / Exp rows</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={allowAdd} onChange={(e) => { setAllowAdd(e.target.checked); reset(); }} /> May add new Bkg / Exp rows</label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" disabled={pending || trimming} onClick={() => send(async () => {
            const r = await allUploadCheckAction(form());
            if (!r.ok) { setMsg(r.message ?? "Error"); setSheets(null); return; }
            setSheets(r.sheets ?? []); setMsg(null); setDone(null);
          }, "The file could not be checked. Reload the page and try again.")}>Check file</button>
          <button className="btn btn-primary" disabled={pending || trimming || !sheets || bad || todo === 0} onClick={() => {
            if (!confirm(`Apply ${todo} change(s) now, in the order Emp, Bkg, Exp?`)) return;
            send(async () => {
              const r = await allUploadCommitAction(form());
              if (r.ok) { setDone(r.done ?? []); setSheets(null); setMsg(null); } else { setMsg(r.message ?? "Error"); if (r.done?.length) setDone(r.done); }
            }, "The server did not confirm the upload. Some changes may have been saved: see the Changes page before uploading again.");
          }}>Apply {todo} change(s)</button>
          {pending && <span className="text-sm text-[var(--muted)]">Working… (a large file can take up to a minute)</span>}
        </div>
      </div>

      {msg && <div className="card border-red-300 bg-red-50 text-sm text-red-800">{msg}</div>}
      {done && (
        <div className="card border-green-300 bg-green-50 text-sm space-y-1">
          {done.length === 0 && <div>Nothing needed changing.</div>}
          {done.map((d) => (
            <div key={d.sheet}><b>{d.sheet}</b>: {d.summary} — {d.applied ? "applied" : "sent for approval"} (change <Link className="underline" href={`/changes/${d.id}`}>#{d.id}</Link>)</div>
          ))}
        </div>
      )}

      {sheets && (
        <div className="card space-y-3">
          {sheets.map((s) => (
            <div key={s.sheet} className={`rounded border p-3 text-sm ${s.badRows ? "border-red-300 bg-red-50" : "border-[var(--line)]"}`}>
              <div className="font-semibold">{s.sheet} — {s.summary}{s.included && <span className={s.badRows ? " text-red-700" : " text-green-700"}> · {s.badRows ? `${s.badRows} row(s) with errors` : "all rows OK"}</span>}</div>
              {s.errors.map((e) => <div key={e} className="text-xs text-red-700">{e}</div>)}
              {s.badRows > s.errors.length && <div className="text-xs text-red-700">… and {s.badRows - s.errors.length} more</div>}
              {s.warnings.map((w) => <div key={w} className="text-xs text-amber-800">{w}</div>)}
              {!!s.details?.length && (
                <div className="mt-2 overflow-x-auto rounded border border-[var(--line)] bg-white">
                  <table className="table">
                    <thead><tr><th>Row</th><th></th><th>{s.sheet === "Emp" ? "Employee" : s.sheet === "Bkg" ? "BkgID" : "Document"}</th><th>Details</th><th>What changes / problems</th></tr></thead>
                    <tbody>
                      {s.details.map((r) => (
                        <tr key={r.row} className={r.errors ? "bg-red-50" : ""}>
                          <td>{r.row}</td>
                          <td><span className={`pill ${PILL[r.kind] ?? "bg-slate-100"}`}>{r.kind}</span></td>
                          <td className="whitespace-nowrap">{r.ref}</td>
                          <td className="max-w-xs whitespace-normal text-xs">{r.info.join(" · ")}</td>
                          <td className="min-w-[18rem] text-xs">
                            {r.changes.map((c) => <div key={c.field}><b>{c.field}</b>: {show(c.from)} → <span className="font-medium text-amber-800">{show(c.to)}</span></div>)}
                            {r.errors && <div className="text-red-700">{r.errors}</div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
