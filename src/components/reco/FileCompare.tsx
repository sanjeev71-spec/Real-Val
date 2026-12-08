"use client";
import { useState } from "react";
import { compareGrids, headingsOf } from "@/lib/reco/compare";
import type { Result } from "@/lib/reco/grid";
import { readSheets, type FileSheet } from "./files";
import { ResultView } from "./ResultView";

type Side = { sheets: FileSheet[]; sheet: number };
const LIKELY = ["bkgid", "docno", "emp", "booking trpl id", "id"];

export function FileCompare() {
  const [sides, setSides] = useState<[Side, Side]>([{ sheets: [], sheet: 0 }, { sheets: [], sheet: 0 }]);
  const [keys, setKeys] = useState<[string, string]>(["", ""]);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const clear = () => { setResult(null); setMsg(""); };

  const headings = sides.map((s) => (s.sheets.length ? headingsOf(s.sheets[s.sheet].grid) : []));
  const common = headings[0].filter((h) => h && headings[1].some((x) => x.toLowerCase() === h.toLowerCase()));
  const guess = LIKELY.map((k) => common.find((h) => h.toLowerCase() === k)).find(Boolean) ?? common[0] ?? "";
  const key = common.includes(keys[0]) ? keys[0] : guess;
  const second = common.includes(keys[1]) && keys[1] !== key ? keys[1] : "";

  const set = (i: 0 | 1, side: Side) => setSides((p) => (i === 0 ? [side, p[1]] : [p[0], side]));
  const pick = async (i: 0 | 1, file?: File) => {
    clear(); set(i, { sheets: [], sheet: 0 });
    if (!file) return;
    setBusy("Reading file…");
    try { set(i, { sheets: await readSheets(file), sheet: 0 }); } catch (e) { setMsg(e instanceof Error ? e.message : "Could not read the file"); }
    setBusy("");
  };

  const input = (i: 0 | 1, label: string) => (
    <div className="flex flex-wrap items-end gap-3">
      <div><label className="label" htmlFor={`f${i}`}>{label}</label><input id={`f${i}`} type="file" accept=".xlsx,.xlsm,.csv" className="text-sm" onChange={(e) => pick(i, e.target.files?.[0])} /></div>
      {sides[i].sheets.length > 1 && (
        <div><label className="label" htmlFor={`s${i}`}>Sheet</label>
          <select id={`s${i}`} className="input" value={sides[i].sheet} onChange={(e) => { set(i, { ...sides[i], sheet: +e.target.value }); clear(); }}>{sides[i].sheets.map((s, n) => <option key={s.name} value={n}>{s.name}</option>)}</select></div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        {input(0, "Old file")}
        {input(1, "New file")}
        <div className="flex flex-wrap items-end gap-3">
          <div><label className="label" htmlFor="key">Match rows on</label>
            <select id="key" className="input" value={key} onChange={(e) => { setKeys([e.target.value, keys[1]]); clear(); }}>{common.map((h) => <option key={h}>{h}</option>)}</select></div>
          <div><label className="label" htmlFor="key2">and (optional)</label>
            <select id="key2" className="input" value={second} onChange={(e) => { setKeys([keys[0], e.target.value]); clear(); }}><option value="">—</option>{common.filter((h) => h !== key).map((h) => <option key={h}>{h}</option>)}</select></div>
          <button className="btn btn-primary" disabled={!key || !!busy} onClick={() => {
            clear(); setBusy("Comparing…");
            setTimeout(() => {
              try { setResult(compareGrids(sides[0].sheets[sides[0].sheet].grid, sides[1].sheets[sides[1].sheet].grid, [key, second].filter(Boolean))); } catch (e) { setMsg(e instanceof Error ? e.message : "Could not compare"); }
              setBusy("");
            }, 20);
          }}>Compare</button>
          {busy && <span className="text-sm text-[var(--muted)]">{busy}</span>}
        </div>
      </div>
      {msg && <div className="card border-red-300 bg-red-50 text-sm text-red-800">{msg}</div>}
      {result && <ResultView result={result} fileName="File-comparison" />}
    </div>
  );
}
