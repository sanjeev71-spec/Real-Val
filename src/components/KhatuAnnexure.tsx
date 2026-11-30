"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { KhatuCol, KhatuData, KhatuListItem } from "@/lib/khatu";
import { USAGE_ROWS, type UsageKey } from "@/lib/khatuShared";
import { COMPANY } from "@/lib/company";
import { deleteKhatuAction, saveKhatuAction } from "@/app/reports/annexure/actions";

interface State { notes: string; ovr: Record<string, Partial<Record<UsageKey, string>>>; hidden: string[] }
const initial = (): State => ({ notes: "", ovr: {}, hidden: [] });
const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const num = (v: string | undefined) => { const x = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const has = (v: string | undefined) => v !== undefined && v.trim() !== "";
function Amt({ v, bold }: { v: number; bold?: boolean }) {
  const r = Math.round(v);
  if (r === 0) return <span className="text-slate-400">-</span>;
  return <span className={`${r < 0 ? "text-red-600" : ""} ${bold ? "font-semibold" : ""}`}>{r < 0 ? `(${inr.format(-r)})` : inr.format(r)}</span>;
}
const fmtD = (s: string) => s.split(", ").map((d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : d)).join(", ");
const PRINT = { printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" } as const;
type Line = { label: string; cell: (c: KhatuCol, i: number) => React.ReactNode; total?: React.ReactNode; bold?: boolean; blank?: boolean };

const SECTIONS: { title: string; color: string; light: string }[] = [
  { title: "BOOKING", color: "#2F5597", light: "#EEF3FB" },
  { title: "COST", color: "#2F5597", light: "#EEF3FB" },
  { title: "BROKER", color: "#7F7F7F", light: "#F4F4F4" },
  { title: "RECEIVED", color: "#C55A11", light: "#FDF0E8" },
  { title: "REVENUE", color: "#548235", light: "#EEF6E8" },
  { title: "USAGE OF SPD", color: "#7030A0", light: "#F3EEF8" },
];

export interface KhatuCaseInfo { id: number; caseNo: string; status: string; updatedAt: string; updatedBy: string }

export function KhatuAnnexure({ data, columns, caseInfo, savedTitle, savedState, canEdit, isMaster }: {
  data: KhatuData; columns: string; caseInfo: KhatuCaseInfo | null; savedTitle: string; savedState: Record<string, unknown> | null; canEdit: boolean; isMaster: boolean;
}) {
  const router = useRouter();
  const [st, setSt] = useState<State>(() => (savedState ? { ...initial(), ...(savedState as Partial<State>) } : initial()));
  const [title, setTitle] = useState(savedTitle);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const [showUnticked, setShowUnticked] = useState(false);
  const cols = data.cols;
  const edit = (fn: (s: State) => State) => { if (!canEdit) return; setSt(fn); setDirty(true); };

  // usage after typed overrides; the last row takes what is left of SPD unless typed
  const usageOf = (c: KhatuCol): Record<UsageKey, number> => {
    const o = st.ovr[c.key] ?? {};
    const u = { ...c.usage };
    for (const r of USAGE_ROWS) if (r.key !== "sachin" && has(o[r.key])) u[r.key] = num(o[r.key]);
    const rest = c.num.SPD - USAGE_ROWS.filter((r) => r.key !== "sachin").reduce((a, r) => a + u[r.key], 0);
    u.sachin = has(o.sachin) ? num(o.sachin) : rest;
    return u;
  };
  const usages = cols.map(usageOf);
  const usageTotal = (u: Record<UsageKey, number>) => USAGE_ROWS.reduce((a, r) => a + u[r.key], 0);
  const totalArea = cols.reduce((a, c) => a + c.num.Area, 0);
  const sumNum = (k: string) => cols.reduce((a, c) => a + (c.num[k] ?? 0), 0);
  const psfTotal = (k: string) => (totalArea ? cols.reduce((a, c) => a + c.num.Area * (c.num[k] ?? 0), 0) / totalArea : 0);
  const totals = { spd: sumNum("SPD"), sachin: usages.reduce((a, u) => a + u.sachin, 0), aman: usages.reduce((a, u) => a + u.aman, 0), comm: usages.reduce((a, u) => a + u.comm, 0) };

  const save = (status: "Draft" | "Final") => {
    if (status === "Final" && !confirm("Mark this annexure Final? Its figures are frozen as of today and only Master can change it after this.")) return;
    setMsg(null);
    start(async () => {
      const summary = { columns: cols.length, spd: Math.round(totals.spd), comm: Math.round(totals.comm), sachin: Math.round(totals.sachin), aman: Math.round(totals.aman), coRev: Math.round(sumNum("CoRev")) };
      const r = await saveKhatuAction({ id: caseInfo?.id ?? null, title, columns, status, state: st as unknown as Record<string, unknown>, summary });
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      setDirty(false);
      setMsg({ ok: true, text: `Saved as ${r.caseNo}` });
      router.push(`/reports/annexure?case=${r.id}`);
      router.refresh();
    });
  };
  const remove = () => {
    if (!caseInfo || !confirm(`Delete ${caseInfo.caseNo}? This cannot be undone.`)) return;
    start(async () => { await deleteKhatuAction(caseInfo.id); router.push("/reports/annexure"); router.refresh(); });
  };

  const textLine = (k: string, label = k): Line => ({ label, blank: cols.every((c) => !(c.text[k] ?? "").trim()), cell: (c) => (k === "BkgLoginDate" ? fmtD(c.text[k] ?? "") : c.text[k] ?? "") });
  const numLine = (k: string, label = k, bold = false): Line => ({ label, bold, blank: cols.every((c) => !Math.round(c.num[k] ?? 0)), cell: (c) => <Amt v={c.num[k] ?? 0} bold={bold} />, total: <Amt v={k.endsWith("PSF") ? psfTotal(k) : sumNum(k)} bold /> });
  const usageLine = (key: UsageKey, label: string): Line => ({
    label,
    blank: usages.every((u) => !Math.round(u[key])),
    cell: (c, i) => {
      const o = st.ovr[c.key]?.[key];
      const auto = key === "sachin" ? c.num.SPD - USAGE_ROWS.filter((r) => r.key !== "sachin").reduce((a, r) => a + usages[i][r.key], 0) : c.usage[key];
      const tip = key === "other" && Object.keys(c.otherHeads).length ? Object.entries(c.otherHeads).map(([h, v]) => `${h}: ${inr.format(v)}`).join(", ") : undefined;
      return (
        <div title={tip}>
          <input
            className={`no-print input !h-7 text-right ${has(o) ? "!border-amber-500 !bg-amber-50 font-semibold" : "!bg-transparent"} `}
            inputMode="decimal"
            readOnly={!canEdit}
            placeholder={Math.round(auto) ? inr.format(Math.round(auto)) : "-"}
            value={o ?? ""}
            onChange={(e) => edit((s) => ({ ...s, ovr: { ...s.ovr, [c.key]: { ...s.ovr[c.key], [key]: e.target.value } } }))}
          />
          <span className="hidden print:inline"><Amt v={usages[i][key]} /></span>
        </div>
      );
    },
    total: <Amt v={usages.reduce((a, u) => a + u[key], 0)} bold />,
  });

  const sections: Line[][] = [
    [textLine("BkgLoginDate"), textLine("FormStatus"), textLine("Director"), textLine("BkgID"), textLine("Client"), textLine("Project"), textLine("BuilderUID"), textLine("UnitNo"), textLine("PaymentPlan")],
    [numLine("Area"), numLine("BSPPSF"), numLine("FormRevisedPSF"), numLine("NetBSPPSF"), numLine("TotalChargesPSF"), numLine("TotalCostPSF"), numLine("TotalCostAmt", "TotalCostAmt", true)],
    [textLine("BrokerName"), numLine("BrokerAmt")],
    [textLine("RC/RA"), numLine("SPD", "SPD", true), numLine("ChqAmt"), numLine("TotalRecdAmt", "TotalRecdAmt", true)],
    [textLine("CSlab"), textLine("CSlabType"), numLine("CoRev", "CoRev", true)],
    [
      ...USAGE_ROWS.map((r) => usageLine(r.key, r.label)),
      { label: "Total", bold: true, cell: (_c, i) => <Amt v={usageTotal(usages[i])} bold />, total: <Amt v={usages.reduce((a, u) => a + usageTotal(u), 0)} bold /> },
      { label: "Difference vs SPD", cell: (c, i) => { const d = Math.round(c.num.SPD - usageTotal(usages[i])); return d ? <span className="font-semibold text-red-600">⚠ {inr.format(d)}</span> : <span className="text-green-700">✔</span>; } },
    ],
  ];

  const allLines = sections.flat();

  return (
    <div className="annexure space-y-3 text-[13px]">
      <div className="rounded-t-md bg-[#1F3864] px-3 py-2 text-white" style={PRINT}>
        <div className="text-[16px] font-bold">ANNEXURE{caseInfo ? ` · ${caseInfo.caseNo}` : ""}{title ? <span className="hidden print:inline"> · {title}</span> : null}</div>
        <input className="no-print mt-1 w-full rounded bg-white/10 px-2 py-1 text-[13px] text-white placeholder:text-white/60" placeholder="Title (e.g. Director name - settlement Nov 2026)" value={title} readOnly={!canEdit} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} />
      </div>

      <div className="no-print flex flex-wrap items-center gap-2 text-[12px]">
        <span className="text-[var(--muted)]">Rows: untick the ones not needed - they are left out of the print and the saved annexure.</span>
        {canEdit && <button type="button" className="btn !h-7" onClick={() => edit((s) => ({ ...s, hidden: [...new Set([...s.hidden, ...allLines.filter((l) => l.blank).map((l) => l.label)])] }))}>Untick blank rows</button>}
        {canEdit && <button type="button" className="btn !h-7" onClick={() => edit((s) => ({ ...s, hidden: [] }))}>Tick all</button>}
        {st.hidden.length > 0 && <label className="flex items-center gap-1"><input type="checkbox" checked={showUnticked} onChange={(e) => setShowUnticked(e.target.checked)} /> Show unticked rows ({st.hidden.length})</label>}
      </div>

      <div className="overflow-x-auto rounded-md border border-[var(--line)] bg-white">
        <table className="table annex">
          <tbody>
            {sections.map((lines, si) => (
              <FragmentRows key={si} title={SECTIONS[si].title} color={SECTIONS[si].color} light={SECTIONS[si].light} lines={lines} cols={cols} showTotal={cols.length > 1}
                hidden={st.hidden} showUnticked={showUnticked} canEdit={canEdit}
                toggle={(label) => edit((s) => ({ ...s, hidden: s.hidden.includes(label) ? s.hidden.filter((x) => x !== label) : [...s.hidden, label] }))} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="no-print text-[12px] text-[var(--muted)]">
        Usage comes from the booking&apos;s Exp lines outside Chq / NOC / Billing: Comm Paid; Outside Broker; Builder Deposit, Cost Adjusted or client money paid back out (Builder Paid); Refund / Client Discount; FT out; any other payment.
        {COMPANY.annexCommModes.length > 0 && <>Comm Paid entered in Mode {COMPANY.annexCommModes.join(" / ")} counts as paid whichever side it is booked. </>}{COMPANY.annexRecdBy.rest} = what is left of SPD; {COMPANY.annexRecdBy.typed} is typed. Type in a box to override a figure (shown in amber); clear it to go back to the worked-out figure.
      </p>

      <div className="rounded-md border border-[var(--line)] bg-white p-3">
        <span className="label">Notes</span>
        <textarea className="input !h-auto" rows={2} readOnly={!canEdit} value={st.notes} onChange={(e) => edit((s) => ({ ...s, notes: e.target.value }))} />
        <div className="mt-10 hidden grid-cols-4 gap-8 text-[11px] text-slate-500 print:grid">
          {["Prepared by", "Checked by", "Director", "Approved (Master)"].map((x) => <div key={x} className="border-t border-slate-400 pt-1">{x}</div>)}
        </div>
      </div>

      <div className="no-print flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>Print / save as PDF</button>
        {canEdit && <button type="button" disabled={busy} className="btn btn-primary" onClick={() => save(caseInfo?.status === "Final" ? "Final" : "Draft")}>{caseInfo ? "Save" : "Save annexure"}</button>}
        {canEdit && caseInfo?.status !== "Final" && <button type="button" disabled={busy} className="btn" onClick={() => save("Final")}>Mark Final</button>}
        {caseInfo?.status === "Final" && isMaster && <button type="button" disabled={busy} className="btn" onClick={() => save("Draft")}>Reopen as Draft</button>}
        {caseInfo && isMaster && <button type="button" disabled={busy} className="btn btn-danger" onClick={remove}>Delete</button>}
        <span className="self-center text-[12px] text-[var(--muted)]">
          {!canEdit ? "Final - only Master can change it." : caseInfo ? `${caseInfo.status} · last saved ${caseInfo.updatedAt.slice(0, 16).replace("T", " ")}${caseInfo.updatedBy ? ` by ${caseInfo.updatedBy}` : ""}${dirty ? " · unsaved changes" : ""}` : "Not saved yet."}
        </span>
        {msg && <span className={`self-center text-[12px] font-semibold ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}

function FragmentRows({ title, color, light, lines, cols, showTotal, hidden, showUnticked, canEdit, toggle }: {
  title: string; color: string; light: string; lines: Line[]; cols: KhatuCol[]; showTotal: boolean; hidden: string[]; showUnticked: boolean; canEdit: boolean; toggle: (label: string) => void;
}) {
  const span = cols.length + 1 + (showTotal ? 1 : 0);
  const visible = lines.filter((l) => !hidden.includes(l.label));
  if (!visible.length && !showUnticked) return null;
  return (
    <>
      <tr className={visible.length ? "" : "print:hidden"}>
        <td colSpan={span} className="!py-1 text-[12px] font-semibold text-white" style={{ background: color, ...PRINT }}>{title}</td>
      </tr>
      {title === "BOOKING" && (
        <tr>
          <td className="font-semibold" style={{ background: light, ...PRINT }}></td>
          {cols.map((c) => <td key={c.key} className="text-center text-[11px] font-semibold" style={{ background: light, ...PRINT }}>{c.found.length ? `#${cols.indexOf(c) + 1}` : `${c.key} - not found`}</td>)}
          {showTotal && <td className="text-center text-[11px] font-semibold" style={{ background: "#D9D9D9", ...PRINT }}>Total</td>}
        </tr>
      )}
      {lines.map((l) => {
        const off = hidden.includes(l.label);
        if (off && !showUnticked) return null;
        return (
          <tr key={l.label} className={`${l.bold ? "font-semibold" : ""} ${off ? "opacity-40 print:hidden" : ""}`}>
            <td className="sticky left-0 z-[1] min-w-[11rem] bg-white">
              <label className="flex items-center gap-2">
                <input type="checkbox" className="no-print" checked={!off} disabled={!canEdit} onChange={() => toggle(l.label)} />
                <span className={off ? "line-through" : ""}>{l.label}</span>
              </label>
            </td>
            {cols.map((c, i) => <td key={c.key} className="wrap min-w-[7.5rem] text-right text-[12px]">{l.cell(c, i)}</td>)}
            {showTotal && <td className="text-right" style={{ background: "#F2F2F2", ...PRINT }}>{l.total ?? ""}</td>}
          </tr>
        );
      })}
    </>
  );
}

/** Saved annexures, newest change first. */
export function KhatuList({ items }: { items: KhatuListItem[] }) {
  const [q, setQ] = useState("");
  const shown = items.filter((x) => !q || `${x.caseNo} ${x.title} ${x.columns} ${x.status}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <section className="card no-print space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="h2 !mb-0">Saved annexures ({items.length})</h2>
        <input className="input !w-64" placeholder="Search number, title or BkgID" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {items.length === 0 ? <p className="text-sm text-[var(--muted)]">Nothing saved yet. Type the BkgIDs above, check the figures and press Save annexure.</p> : (
        <div className="tablewrap">
          <table className="table">
            <thead><tr><th>No</th><th>Status</th><th>Title</th><th>Bookings</th><th className="text-right">SPD</th><th className="text-right">Comm paid</th><th className="text-right">{COMPANY.annexRecdBy.rest}</th><th className="text-right">{COMPANY.annexRecdBy.typed}</th><th className="text-right">CoRev</th><th>Last saved</th></tr></thead>
            <tbody>
              {shown.map((x) => (
                <tr key={x.id}>
                  <td><Link className="font-semibold text-[var(--accent)] underline" href={`/reports/annexure?case=${x.id}`}>{x.caseNo}</Link></td>
                  <td><span className={`rounded px-1.5 py-0.5 text-[11px] ${x.status === "Final" ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-600"}`}>{x.status}</span></td>
                  <td className="wrap max-w-[16rem]">{x.title}</td>
                  <td className="wrap max-w-[18rem] text-[12px]">{x.columns}</td>
                  {(["spd", "comm", "sachin", "aman", "coRev"] as const).map((k) => <td key={k} className="text-right"><Amt v={x.summary[k] ?? 0} /></td>)}
                  <td className="text-[12px]">{x.updatedAt.slice(0, 10)}{x.updatedBy ? ` · ${x.updatedBy}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
