"use client";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { DEMAND_COLUMNS, type DemandRow } from "@/lib/calc/demand";
import { fmtDate, fmtNum } from "@/lib/format";

type Tab = "due" | "dueLive" | "dueNotLive" | "cleared" | "nocost" | "all";
const TABS: [Tab, string][] = [["due", "Demand Due"], ["dueLive", "Demand Due - Live"], ["dueNotLive", "Demand Due - Not Live"], ["cleared", "Demand Cleared"], ["nocost", "Cost Missing"], ["all", "All"]];
const STATUS_TEXT: Record<string, string> = { due: "Due", cleared: "Cleared", nocost: "Cost Missing", cancelled: "Cancelled" };
const isLive = (r: DemandRow) => r.FormStatus.trim().toLowerCase() === "live";
const isNotLive = (r: DemandRow) => r.FormStatus.trim().toLowerCase() === "not live";
const inTab = (r: DemandRow, tab: Tab) =>
  tab === "all" ? true : tab === "dueLive" ? r.status === "due" && isLive(r) : tab === "dueNotLive" ? r.status === "due" && isNotLive(r) : r.status === tab;
/** Font colour of a booking row: cancelled red; BBA Done with SPD not matching blue; Not Live purple. */
const rowFont = (r: DemandRow) => (r.status === "cancelled" ? "text-red-600" : r.spdMismatch ? "text-blue-700 font-medium" : isNotLive(r) ? "text-violet-700" : "");
const FORM_STATUSES = ["Live", "Not Live", "Cancel"];
const SEARCH: [keyof DemandRow, string][] = [
  ["Director", "Director"], ["Builder", "Builder"], ["Project", "Project"], ["Client", "Client Name"], ["BkgID", "BkgID"], ["UnitNo", "UnitNo"],
];
/** Per-sq-ft rates are not added up in subtotals. */
const NO_SUM = new Set(["BSPPSF", "AgreementRevisedPSF", "OtherChargesPSF", "TotalCostPSF"]);
const TOTAL_ROW = "bg-slate-100 font-bold [&>td]:border-y-2 [&>td]:border-slate-800";

const cell = (kind: string, v: unknown) =>
  kind === "date" ? fmtDate(v as number | null) : kind === "num" ? fmtNum(typeof v === "number" ? Math.round(v) : v) : String(v ?? "");

function sumRows(rowsIn: DemandRow[]) {
  const rows = rowsIn.filter((r) => r.status !== "cancelled"); // cancelled bookings are listed but not added up
  const t: Partial<Record<keyof DemandRow, number>> = {};
  for (const [k, , kind] of DEMAND_COLUMNS) if (kind === "num" && !NO_SUM.has(k)) t[k] = rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  return t;
}

export function DemandReport({ rows }: { rows: DemandRow[] }) {
  const [tab, setTab] = useState<Tab>("due");
  const [q, setQ] = useState<Record<string, string>>({});
  const [fs, setFs] = useState(""); // FormStatus filter (exact)
  const directors = useMemo(() => [...new Set(rows.filter((r) => r.status !== "cancelled" && r.Director).map((r) => r.Director))].sort((a, b) => a.localeCompare(b)), [rows]);
  const [dir, setDir] = useState("");

  const counts = useMemo(() => Object.fromEntries(TABS.map(([t]) => [t, rows.filter((r) => inTab(r, t)).length])) as Record<Tab, number>, [rows]);

  const shown = useMemo(() => {
    const terms = SEARCH.map(([k]) => [k, (q[k] ?? "").trim().toLowerCase()] as const).filter(([, v]) => v);
    return rows
      .filter((r) => inTab(r, tab))
      .filter((r) => !fs || r.FormStatus.trim().toLowerCase() === fs.toLowerCase())
      .filter((r) => terms.every(([k, v]) => String(r[k] ?? "").toLowerCase().includes(v)));
  }, [rows, tab, q, fs]);

  // rows arrive sorted by Director, so consecutive rows form each Director's group
  const groups = useMemo(() => {
    const g: { director: string; rows: DemandRow[] }[] = [];
    for (const r of shown) {
      const last = g[g.length - 1];
      if (last && last.director === r.Director) last.rows.push(r);
      else g.push({ director: r.Director, rows: [r] });
    }
    return g;
  }, [shown]);
  const grand = useMemo(() => sumRows(shown), [shown]);

  const totalCells = (label: string, t: Partial<Record<keyof DemandRow, number>>, n: number) =>
    DEMAND_COLUMNS.map(([k, , kind], i) => (
      <td key={k} className={kind === "num" ? "text-right" : ""}>
        {i === 0 ? `${label} (${n})` : t[k] !== undefined ? fmtNum(Math.round(t[k]!)) : ""}
      </td>
    ));

  function downloadCsv() {
    const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const fmt = (r: DemandRow, k: keyof DemandRow, kind: string) =>
      kind === "date" ? fmtDate(r[k] as number | null) : kind === "num" ? String(Math.round(Number(r[k]) || 0)) : String(r[k] ?? "");
    const total = (label: string, t: Partial<Record<keyof DemandRow, number>>) =>
      ["", ...DEMAND_COLUMNS.map(([k], i) => (i === 0 ? label : t[k] !== undefined ? String(Math.round(t[k]!)) : ""))].map(esc).join(",");
    const lines = [["Status", ...DEMAND_COLUMNS.map(([, h]) => h)].join(",")];
    for (const g of groups) {
      for (const r of g.rows) lines.push([STATUS_TEXT[r.status], ...DEMAND_COLUMNS.map(([k, , kind]) => fmt(r, k, kind))].map(esc).join(","));
      lines.push(total(`Subtotal — ${g.director}`, sumRows(g.rows)));
    }
    lines.push(total("GRAND TOTAL", grand));
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Demand-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map(([t, label]) => (
          <button key={t} className={`btn ${tab === t ? "btn-primary" : ""}`} onClick={() => setTab(t)}>
            {label} <span className="opacity-70">({counts[t]})</span>
          </button>
        ))}
        <button className="btn ml-auto" onClick={downloadCsv}>Download this view (.csv)</button>
      </div>

      <div className="card flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="d-dir">Director-wise demand file (.xlsx)</label>
          <select id="d-dir" className="input min-w-52" value={dir} onChange={(e) => setDir(e.target.value)}>
            <option value="">— choose a Director —</option>
            {directors.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <a className={`btn btn-primary ${dir ? "" : "pointer-events-none opacity-50"}`} href={dir ? `/api/export/demand-director?d=${encodeURIComponent(dir)}` : undefined}>Download</a>
        {directors.length > 1 && <a className="btn" href="/api/export/demand-director?d=all">All Directors (.zip, a file each)</a>}
        <p className="w-full text-xs text-[var(--muted)]">Live bookings, then Not Live, each with a total: BrokerName, Client, BkgLoginDate, Area, Cost + GST (Adjusted), 1st Demand Amt (40%) incl. GST, ChqAmt Recd, 1st Net Demand Including GST and Delay Days. Cancelled bookings are left out.</p>
      </div>

      <SearchBoxes fields={SEARCH as [string, string][]} q={q} setQ={setQ} onClear={() => setFs("")} active={!!fs}>
        <div>
          <label className="label" htmlFor="s-fs">FormStatus</label>
          <select id="s-fs" className="input" value={fs} onChange={(e) => setFs(e.target.value)}>
            <option value="">All</option>
            {FORM_STATUSES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </div>
      </SearchBoxes>

      <p className="text-sm text-[var(--muted)]">
        {shown.length} booking(s) · Total net demand outstanding <b>₹{fmtNum(Math.round(grand.TotalOutstanding ?? 0))}</b> · 1st net demand incl. GST <b>₹{fmtNum(Math.round(grand.FirstNetDemandGST ?? 0))}</b>
        <span className="ml-3 inline-block h-3 w-3 rounded-sm bg-green-100 align-middle" /> cleared
        <span className="ml-3 inline-block h-3 w-3 rounded-sm bg-amber-100 align-middle" /> cost missing
        <span className="ml-3 font-semibold text-violet-700">Not Live</span>
        <span className="ml-3 font-semibold text-red-600">Cancelled (not in totals)</span>
        <span className="ml-3 font-semibold text-blue-700" title="BBA Status is BBA Done and SPD Recd differs from Area × AgreementRevisedPSF by more than ₹100">BBA Done, SPD not matching</span>
      </p>

      <div className="card max-h-[70vh] overflow-auto p-0">
        <table className="table whitespace-nowrap">
          <thead className="sticky top-0 z-10 bg-white">
            <tr>{DEMAND_COLUMNS.map(([k, h, kind]) => <th key={k} className={kind === "num" || kind === "int" ? "text-right" : ""}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.director}>
                {g.rows.map((r) => (
                  <tr key={r.BkgID} className={`${r.status === "cleared" ? "bg-green-50" : r.status === "nocost" ? "bg-amber-50" : ""} ${rowFont(r)}`}
                    title={r.spdMismatch ? `BBA Done: SPD Recd ₹${fmtNum(Math.round(r.SPD))} vs Area × AgreementRevisedPSF ₹${fmtNum(Math.round(r.ExpectedSPD))}` : undefined}>
                    {DEMAND_COLUMNS.map(([k, , kind]) => (
                      <td key={k} className={`${kind === "num" || kind === "int" ? "text-right" : ""} ${k === "DelayDays" && r.DelayDays > 0 ? "font-semibold text-red-700" : ""}`}>
                        {k === "BkgID" ? <Link className="underline" href={`/bookings/${r.BkgID}`}>{r.BkgID}</Link> : cell(kind, r[k])}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className={TOTAL_ROW}>{totalCells(`Subtotal — ${g.director}`, sumRows(g.rows), g.rows.filter((r) => r.status !== "cancelled").length)}</tr>
              </Fragment>
            ))}
            {groups.length > 0 && <tr className={`${TOTAL_ROW} bg-slate-200`}>{totalCells("GRAND TOTAL", grand, shown.filter((r) => r.status !== "cancelled").length)}</tr>}
            {!shown.length && <tr><td colSpan={DEMAND_COLUMNS.length} className="text-[var(--muted)]">No bookings match.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Row of partial-text search boxes (shared with the Bkg page). */
export function SearchBoxes({ fields, q, setQ, children, onClear, active = false }: { fields: [string, string][]; q: Record<string, string>; setQ: (f: (x: Record<string, string>) => Record<string, string>) => void; children?: React.ReactNode; onClear?: () => void; active?: boolean }) {
  return (
    <div className={`card grid grid-cols-2 gap-3 md:grid-cols-3 ${children ? "lg:grid-cols-7" : "lg:grid-cols-6"}`}>
      {children}
      {fields.map(([k, label]) => (
        <div key={k}>
          <label className="label" htmlFor={`s-${k}`}>{label}</label>
          <input id={`s-${k}`} className="input" placeholder="contains…" value={q[k] ?? ""} onChange={(e) => setQ((x) => ({ ...x, [k]: e.target.value }))} />
        </div>
      ))}
      {(Object.values(q).some(Boolean) || active) && (
        <button className="btn col-span-2 md:col-span-3 lg:col-span-full" onClick={() => { setQ(() => ({})); onClear?.(); }}>Clear search</button>
      )}
    </div>
  );
}
