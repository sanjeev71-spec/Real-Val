"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { DemandRow } from "@/lib/calc/demand";
import { DD_COLS, DD_LABEL_COL, DD_NOTE, DD_RIGHT_FROM, ddTotals, directorDemand, nameOf } from "@/lib/demandDirector";
import { explainFigure, explainTotal, type DdDetail, type Explain, type ExLine } from "@/lib/demandExplain";
import { fmtDate, fmtNum } from "@/lib/format";

type Tab = "all" | "active" | "inactive";
const HEAD = "bg-[#a6a6a6] text-black";
const SECTION = "bg-[#d9d9d9] font-bold";
const LIVE_TOTAL = "bg-[#acb9ca] font-bold";
const NOT_LIVE_TOTAL = "bg-[#d9c3b8] font-bold";
const FIG = "cursor-pointer hover:underline decoration-dotted";

const show = (kind: string, v: string | number | null) =>
  kind === "date" ? fmtDate(v as number | null) : kind === "num" ? (Math.round(Number(v) || 0) === 0 ? "-" : fmtNum(v)) : String(v ?? "");

export function DemandDirectorView({ directors: info, rows, details, asOf }: { directors: { name: string; active: boolean }[]; rows: DemandRow[]; details: Record<string, DdDetail>; asOf: string }) {
  const [tab, setTab] = useState<Tab>("all");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pop, setPop] = useState<Explain | null>(null);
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
          <span className="text-xs text-[var(--muted)]">One Director downloads as .xlsx; several as one .zip with a file each. Inactive Directors are shown in red. Click any figure to see how it is worked out.</span>
        </div>
      </div>

      {!picked.length && <p className="text-sm text-[var(--muted)]">Tick one or more Directors to see their demand here.</p>}
      {picked.map((d) => <DirectorBlock key={d.name} director={d.name} rows={rows} details={details} asOf={asOf} onExplain={setPop} />)}
      {pop && <ExplainPopup ex={pop} onClose={() => setPop(null)} />}
    </div>
  );
}

function DirectorBlock({ director, rows, details, asOf, onExplain }: { director: string; rows: DemandRow[]; details: Record<string, DdDetail>; asOf: string; onExplain: (e: Explain) => void }) {
  const { live, notLive } = useMemo(() => directorDemand(director, rows), [director, rows]);
  const n = DD_COLS.length;
  const section = (label: string, list: DemandRow[], totalLabel: string, cls: string) => {
    const t = ddTotals(list);
    return (
      <Fragment>
        <tr className={SECTION}><td colSpan={n}>{label}</td></tr>
        {list.map((r) => (
          <tr key={r.BkgID}>
            {DD_COLS.map((c, i) => {
              const fig = i >= DD_RIGHT_FROM;
              return (
                <td key={c.k} className={`${fig ? `text-right ${FIG}` : ""} ${c.k === "Delay" && r.DelayDays > 0 ? "font-semibold text-red-700" : ""}`}
                  onClick={fig ? () => onExplain(explainFigure(c.k, r, details[r.BkgID.toUpperCase()], asOf)) : undefined} title={fig ? "Click to see how this is worked out" : undefined}>
                  {c.k === "BkgID" ? <Link className="underline" href={`/bookings/${r.BkgID}`}>{r.BkgID}</Link> : show(c.kind, c.v(r))}
                </td>
              );
            })}
          </tr>
        ))}
        <tr className={cls}>
          {DD_COLS.map((c, i) => (
            <td key={c.k} className={`${i >= DD_RIGHT_FROM ? "text-right" : ""} ${c.sum ? FIG : ""}`}
              onClick={c.sum ? () => onExplain(explainTotal(c.h, `${nameOf(director)} · ${totalLabel}`, list.map((r) => ({ id: r.BkgID, client: r.Client, value: c.v(r) as number })))) : undefined}>
              {i === DD_LABEL_COL ? `${totalLabel} (${list.length})` : c.sum ? show("num", t[c.k]) : ""}
            </td>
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

const lineValue = (l: ExLine) =>
  l.value === null || l.value === "" ? "-"
    : l.kind === "date" ? fmtDate(l.value as number)
    : l.kind === "text" || typeof l.value === "string" ? String(l.value)
    : l.kind === "days" ? String(l.value)
    : l.kind === "psf" ? (l.value as number).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : fmtNum(Math.round(l.value as number));

function ExplainPopup({ ex, onClose }: { ex: Explain; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={ex.title} className="max-h-[85vh] w-full max-w-2xl overflow-auto rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-start justify-between gap-4">
          <h2 className="text-base font-bold">{ex.title}</h2>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
        {ex.intro && <p className="mb-3 text-sm text-[var(--muted)]">{ex.intro}</p>}
        {ex.lines.length > 0 && (
          <table className="table text-sm">
            <tbody>
              {ex.lines.map((l, i) => (
                <tr key={i} className={`${l.strong ? "font-semibold" : ""} ${l.gap ? "[&>td]:border-t-2 [&>td]:border-slate-400" : ""}`}>
                  <td>{l.label}{l.how && <div className="text-xs font-normal text-[var(--muted)]">{l.how}</div>}</td>
                  <td className="whitespace-nowrap text-right align-top">{lineValue(l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {ex.cheques && (
          <table className="table mt-3 text-sm">
            <thead><tr><th>Value date</th><th>Chq/UTR No</th><th>Bank</th><th>Narration</th><th>R/P</th><th className="text-right">Amount</th></tr></thead>
            <tbody>
              {ex.cheques.map((c, i) => (
                <tr key={i}><td>{c.date ? `${c.date.slice(8, 10)}-${c.date.slice(5, 7)}-${c.date.slice(0, 4)}` : "-"}</td><td>{c.no || "-"}</td><td>{c.bank || "-"}</td><td className="whitespace-normal">{c.note || "-"}</td><td>{c.rp}</td><td className="text-right">{fmtNum(Math.round(c.amount))}</td></tr>
              ))}
              {!ex.cheques.length && <tr><td colSpan={6} className="text-[var(--muted)]">No cheque entries in Exp for this booking.</td></tr>}
              {ex.cheques.length > 0 && <tr className="font-semibold"><td colSpan={5}>Total</td><td className="text-right">{fmtNum(Math.round(ex.cheques.reduce((t, c) => t + c.amount, 0)))}</td></tr>}
            </tbody>
          </table>
        )}
        {ex.total && (
          <table className="table text-sm">
            <thead><tr><th>BkgID</th><th>Client</th><th className="text-right">Value</th></tr></thead>
            <tbody>
              {ex.total.rows.map((r) => <tr key={r.id}><td>{r.id}</td><td>{r.client}</td><td className="text-right">{show("num", r.value)}</td></tr>)}
              <tr className="font-semibold [&>td]:border-t-2 [&>td]:border-slate-400"><td colSpan={2}>Total</td><td className="text-right">{show("num", ex.total.sum)}</td></tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
