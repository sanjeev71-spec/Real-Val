"use client";
import { useState, useTransition } from "react";
import { opsRecoAction } from "@/app/reports/reco/actions";
import type { Result } from "@/lib/reco/grid";
import { parseOps } from "@/lib/reco/ops";
import { readSheets } from "./files";
import { ResultView } from "./ResultView";

export function OpsReco() {
  const [file, setFile] = useState<ReturnType<typeof parseOps> | null>(null);
  const [reading, setReading] = useState(false);
  const [builder, setBuilder] = useState("");
  const [ids, setIds] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const clear = () => { setResult(null); setMsg(""); };

  const pick = async (f?: File) => {
    clear(); setFile(null);
    if (!f) return;
    setReading(true);
    try {
      const sheets = await readSheets(f);
      const grid = (name: string) => {
        const s = sheets.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
        if (!s) throw new Error(`The file has no sheet "${name}".`);
        return s.grid;
      };
      setFile(parseOps(grid("AllBkg"), grid("BkgDetail")));
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not read the file"); }
    setReading(false);
  };

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div><label className="label" htmlFor="file">Truevisory-Bookings file (.xlsx)</label><input id="file" type="file" accept=".xlsx" className="text-sm" onChange={(e) => pick(e.target.files?.[0])} /></div>
          {reading && <span className="text-sm text-[var(--muted)]">Reading file… a large file takes a little while.</span>}
          {file && <span className="text-sm text-[var(--muted)]">{file.bookings.length} booking row(s), {file.receipts.length} receipt line(s) read.</span>}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className="label" htmlFor="builder">Builder contains (blank = all)</label><input id="builder" className="input" value={builder} onChange={(e) => { setBuilder(e.target.value); clear(); }} /></div>
          <div className="min-w-[20rem] grow"><label className="label" htmlFor="ids">Only these Booking Trpl Ids (blank = all)</label><input id="ids" className="input" value={ids} onChange={(e) => { setIds(e.target.value); clear(); }} /></div>
          <button className="btn btn-primary" disabled={!file || pending} onClick={() => { clear(); start(async () => {
            const r = await opsRecoAction(file!, { builder, erps: ids.split(/[\s,;]+/).filter(Boolean) });
            if (r.ok) setResult(r.result); else setMsg(r.message);
          }); }}>Reconcile</button>
          {pending && <span className="text-sm text-[var(--muted)]">Matching…</span>}
        </div>
      </div>
      {msg && <div className="card border-red-300 bg-red-50 text-sm text-red-800">{msg}</div>}
      {result && <ResultView result={result} fileName="Operations-reco" />}
    </div>
  );
}
