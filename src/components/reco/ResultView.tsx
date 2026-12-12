"use client";
import { useState, type ReactNode } from "react";
import type { Cell, Result } from "@/lib/reco/grid";
import { fmtDate, fmtNum } from "@/lib/format";
import { downloadResult } from "./files";

const SHOWN = 500;

/** Summary, one tab per sheet and the Excel download, for every reconciliation and comparison. */
export interface TickList {
  /** the sheet that gets tick boxes */
  sheet: string;
  ticked: Set<number>;
  /** rows already dealt with: shown ticked-off and cannot be ticked again */
  done: Set<number>;
  onTick: (rows: number[], on: boolean) => void;
  below: ReactNode;
}

export function ResultView({ result, fileName, tick }: { result: Result; fileName: string; tick?: TickList }) {
  const first = Math.max(0, result.sheets.findIndex((s) => s.rows.length));
  const [tab, setTab] = useState(first);
  const s = result.sheets[tab] ?? result.sheets[0];
  const ticking = tick && tick.sheet === s.name ? tick : null;
  const shownRows = s.rows.slice(0, SHOWN).map((_, n) => n).filter((n) => !ticking?.done.has(n));
  const cell = (v: Cell, i: number) => (s.dates?.includes(i) ? fmtDate(v) : s.money?.includes(i) && typeof v === "number" ? fmtNum(v) : v ?? "");

  return (
    <div className="space-y-3">
      {result.warnings.length > 0 && <div className="card border-amber-300 bg-amber-50 text-sm">{result.warnings.map((w) => <div key={w}>{w}</div>)}</div>}
      <div className="card flex flex-wrap items-start gap-x-8 gap-y-2 py-3">
        {result.summary.map(([k, v]) => (
          <div key={k}><div className="label">{k}</div><div className="text-[15px] font-semibold tabular-nums">{typeof v === "number" ? fmtNum(v) : v}</div></div>
        ))}
        <button className="btn btn-primary ml-auto" onClick={() => downloadResult(result, fileName)}>Download Excel</button>
      </div>
      <div className="flex flex-wrap gap-1">
        {result.sheets.map((x, i) => (
          <button key={x.name} className={`btn ${i === tab ? "btn-primary" : ""}`} aria-pressed={i === tab} onClick={() => setTab(i)}>{x.name} ({x.rows.length})</button>
        ))}
      </div>
      {s.note && <p className="text-sm text-[var(--muted)]">{s.note}</p>}
      {s.rows.length === 0 ? <div className="card text-sm text-[var(--muted)]">Nothing in this list.</div> : (
        <div className="tablewrap">
          <table className="table">
            <thead><tr>{ticking && <th><input type="checkbox" aria-label="Tick all shown" checked={shownRows.length > 0 && shownRows.every((n) => ticking.ticked.has(n))} onChange={(e) => ticking.onTick(shownRows, e.target.checked)} /></th>}{s.head.map((h, i) => <th key={i} className={s.money?.includes(i) ? "text-right" : ""}>{h}</th>)}</tr></thead>
            <tbody>
              {s.rows.slice(0, SHOWN).map((r, n) => (
                <tr key={n} className={ticking?.ticked.has(n) ? "bg-sky-50" : ""}>{ticking && <td>{ticking.done.has(n) ? <span className="text-xs text-emerald-700">Added</span> : <input type="checkbox" aria-label={`Tick row ${n + 1}`} checked={ticking.ticked.has(n)} onChange={(e) => ticking.onTick([n], e.target.checked)} />}</td>}{s.head.map((_, i) => <td key={i} className={s.money?.includes(i) ? "text-right" : "max-w-[22rem] truncate"} title={typeof r[i] === "string" && (r[i] as string).length > 40 ? (r[i] as string) : undefined}>{cell(r[i] ?? null, i)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {ticking?.below}
      {s.rows.length > SHOWN && <p className="text-sm text-[var(--muted)]">First {SHOWN} of {s.rows.length} rows shown; the Excel download has all of them.</p>}
    </div>
  );
}
