"use client";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import type { DemandRow } from "@/lib/calc/demand";
import { DD_COLS, DD_NOTE, DD_RIGHT_FROM, ddTotals, directorDemand, nameOf } from "@/lib/demandDirector";
import { fmtDate, fmtNum } from "@/lib/format";

type Tab = "all" | "active" | "inactive";
const HEAD = "bg-[#a6a6a6] text-black";
const SECTION = "bg-[#d9d9d9] font-bold";
const LIVE_TOTAL = "bg-[#acb9ca] font-bold";
const NOT_LIVE_TOTAL = "bg-[#d9c3b8] font-bold";

const show = (kind: string, v: string | number | null) =>
  kind === "date" ? fmtDate(v as number | null) : kind === "num" ? (Math.round(Number(v) || 0) === 0 ? "-" : fmtNum(v)) : kind === "int" ? String(v ?? "") : String(v ?? "");

export function DemandDirectorView({ directors: info, rows, asOf }: { directors: { name: string; active: boolean }[]; rows: DemandRow[]; asOf: string }) {
  const [tab, setTab] = useState<Tab>("all");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const shown = (d: { active: boolean }) => tab === "all" || (tab === "active") === d.active;
  const toggle = (d: string) => setSel((p) => { const n = new Set(p); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  const picked = useMemo(() => info.filter((d) => sel.has(d.name)), [info, sel]);
  const href = picked.length ? `/api/export/demand-director?${picked.map((d) => `d=${encodeURIComponent(d.name)}`).join("&")}` : undefined;

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="label flex flex-wrap items-center gap-3">Directors ({sel.size} selected)
          <span className="flex gap-1">
            {([["all", `All (${info.length})`], ["active", `Active (${info.filter((d) => d.active).length})`], ["inactive", `Inactive (${info.filter((d) => !d.active).length})`]] as [Tab, string][]).map(([t, l]) => (
              <button key={t} type="button" className={`btn ${tab === t ? "btn-primary" : ""}`} onClick={() => setTab(t)}>{l}</button>
            ))}
          </span>
          <button type="button" className="underline" onClick={() => setSel(new Set(info.filter(shown).map((d) => d.name)))}>Select all</button>
          <button type="button" className="underline" onClick={() => setSel(new Set())}>Clear</button>
        </div>
        <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {info.map((d) => (
            <label key={d.name} className={`flex items-center gap-2 text-sm ${shown(d) ? "" : "hidden"} ${d.active ? "" : "font-medium text-red-600"}`}>
              <input type="checkbox" checked={sel.has(d.name)} onChange={() => toggle(d.name)} />{d.name}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a className={`btn btn-primary ${href ? "" : "pointer-events-none opacity-50"}`} href={href}>
            Download {picked.length > 1 ? `(${picked.length} files, .zip)` : "(.xlsx)"}
          </a>
          <span className="text-xs text-[var(--muted)]">One Director downloads as .xlsx; several as one .zip with a file each. Inactive Directors are shown in red.</span>
        </div>
      </div>

      {!picked.length && <p className="text-sm text-[var(--muted)]">Tick one or more Directors to see their demand here.</p>}
      {picked.map((d) => <DirectorBlock key={d.name} director={d.name} rows={rows} asOf={asOf} />)}
    </div>
  );
}

function DirectorBlock({ director, rows, asOf }: { director: string; rows: DemandRow[]; asOf: string }) {
  const { live, notLive } = useMemo(() => directorDemand(director, rows), [director, rows]);
  const n = DD_COLS.length;
  const section = (label: string, list: DemandRow[], totalLabel: string, cls: string) => {
    const t = ddTotals(list);
    return (
      <Fragment>
        <tr className={SECTION}><td colSpan={n}>{label}</td></tr>
        {list.map((r) => (
          <tr key={r.BkgID}>
            {DD_COLS.map((c, i) => (
              <td key={c.k} className={`${i >= DD_RIGHT_FROM ? "text-right" : ""} ${c.k === "Delay" && r.DelayDays > 0 ? "font-semibold text-red-700" : ""}`}>
                {c.k === "BkgID" ? <Link className="underline" href={`/bookings/${r.BkgID}`}>{r.BkgID}</Link> : show(c.kind, c.v(r))}
              </td>
            ))}
          </tr>
        ))}
        <tr className={cls}>
          {DD_COLS.map((c, i) => (
            <td key={c.k} className={i >= DD_RIGHT_FROM ? "text-right" : ""}>{i === 3 ? `${totalLabel} (${list.length})` : c.sum ? show("num", t[c.k]) : ""}</td>
          ))}
        </tr>
      </Fragment>
    );
  };
  return (
    <div className="card space-y-2 p-0">
      <div className="px-4 pt-3">
        <div className="text-base font-bold">Demand - {nameOf(director)} - as on {asOf}</div>
        <div className="text-xs italic text-[var(--muted)]">{DD_NOTE}</div>
      </div>
      <div className="max-h-[70vh] overflow-auto">
        <table className="table whitespace-nowrap">
          <thead className="sticky top-0 z-10">
            <tr>{DD_COLS.map((c, i) => <th key={c.k} className={`${HEAD} whitespace-normal align-top ${i >= DD_RIGHT_FROM ? "text-right" : ""}`} style={{ minWidth: `${c.w * 0.5}rem` }}>{c.h}</th>)}</tr>
          </thead>
          <tbody>
            {section("LIVE BOOKINGS", live, "Live Total", LIVE_TOTAL)}
            <tr><td colSpan={n} className="h-3 p-0" /></tr>
            {section("NOT LIVE BOOKINGS", notLive, "Not Live Total", NOT_LIVE_TOTAL)}
          </tbody>
        </table>
      </div>
    </div>
  );
}
