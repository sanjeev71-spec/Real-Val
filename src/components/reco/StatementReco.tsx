"use client";
import { useState, useTransition } from "react";
import { addStatementLinesAction, statementRecoAction, type AddReply } from "@/app/reports/reco/actions";
import { fmtNum } from "@/lib/format";
import type { Result } from "@/lib/reco/grid";
import type { PdfStatement } from "@/lib/reco/pdf";
import { parseStatement, type StatementOptions } from "@/lib/reco/statement";
import { readSheets, type FileSheet } from "./files";
import { readPdfStatement } from "./pdfFile";
import { ResultView } from "./ResultView";
import type { Sheet } from "@/lib/reco/grid";

const NOT_IN_EXP = "In statement not in Exp";

export function StatementReco({ modes, heads }: { modes: string[]; heads: string[] }) {
  const [sheets, setSheets] = useState<FileSheet[]>([]);
  const [sheet, setSheet] = useState(0);
  const [reading, setReading] = useState(false);
  const [f, setF] = useState({ mode: "", head: "", bkgIds: "", party: "" });
  const [debitIsIn, setDebitIsIn] = useState(false);
  const [amountIs, setAmountIs] = useState<StatementOptions["amountIs"]>("either");
  const [days, setDays] = useState(5);
  const [result, setResult] = useState<Result | null>(null);
  const [msg, setMsg] = useState("");
  const [read, setRead] = useState("");
  const [pending, start] = useTransition();
  const [pdf, setPdf] = useState<PdfStatement | null>(null);
  const [fileName, setFileName] = useState("");
  const [eitherWay, setEitherWay] = useState(false); // a single Amount column: money in or out is not known
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [added, setAdded] = useState<Set<number>>(new Set());
  const [asked, setAsked] = useState<AddReply | null>(null);
  const [outcome, setOutcome] = useState<AddReply | null>(null);
  const [adding, startAdd] = useTransition();
  const [gstRate, setGstRate] = useState(18);
  const [tdsRate, setTdsRate] = useState(2);
  const billing = f.mode.toLowerCase() === "billing";
  const clear = () => { setResult(null); setMsg(""); setRead(""); setTicked(new Set()); setAdded(new Set()); setAsked(null); setOutcome(null); };

  const pick = async (file?: File) => {
    clear(); setSheets([]); setSheet(0); setPdf(null); setFileName(file?.name ?? "");
    if (!file) return;
    setReading(true);
    try {
      if (/\.pdf$/i.test(file.name)) {
        const p = await readPdfStatement(file);
        setPdf(p);
        setDebitIsIn(p.bankBook);
        setSheets([{ name: "PDF", grid: p.grid }]);
      } else setSheets(await readSheets(file));
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not read the file"); }
    setReading(false);
  };

  const go = () => {
    clear();
    let parsed: ReturnType<typeof parseStatement>;
    try { parsed = parseStatement(sheets[sheet].grid, { debitIsIn, amountIs }); } catch (e) { return setMsg(e instanceof Error ? e.message : "Could not read the statement"); }
    setEitherWay(parsed.lines.some((l) => l.either));
    setRead(`Heading found on row ${parsed.headerRow}; columns used: ${parsed.columns.join(", ")}. ${parsed.lines.length} line(s) read.`);
    start(async () => {
      const r = await statementRecoAction(parsed.lines, f, days);
      if (r.ok) setResult(r.result); else setMsg(r.message);
    });
  };

  const notInExp = (): Sheet | undefined => result?.sheets.find((x) => x.name === NOT_IN_EXP);
  const tickRows = (rows: number[], on: boolean) => { setAsked(null); setOutcome(null); setTicked((t) => { const n = new Set(t); rows.forEach((r) => (on ? n.add(r) : n.delete(r))); return n; }); };
  const chosen = () => [...ticked].sort((a, b) => a - b).flatMap((n) => {
    const r = notInExp()?.rows[n];
    return r ? [{ row: Number(r[0]), date: String(r[1]), particulars: String(r[2] ?? ""), ref: String(r[3] ?? ""), value: Number(r[4]) }] : [];
  });
  const addLines = (commit: boolean) => startAdd(async () => {
    const reply = await addStatementLinesAction(chosen(), { mode: f.mode, fileName, gstRate, tdsRate }, commit);
    if (!commit) return setAsked(reply);
    setOutcome(reply);
    if (reply.ok) { setAdded((a) => new Set([...a, ...ticked])); setTicked(new Set()); setAsked(null); } else setAsked(null);
  });

  const select = (id: "mode" | "head", label: string, list: string[]) => (
    <div><label className="label" htmlFor={id}>{label}</label>
      <select id={id} className="input" value={f[id]} onChange={(e) => { setF({ ...f, [id]: e.target.value }); clear(); }}><option value="">Any</option>{list.map((x) => <option key={x}>{x}</option>)}</select></div>
  );

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div><label className="label" htmlFor="file">1. Statement (.pdf, .xlsx or .csv)</label><input id="file" type="file" accept=".pdf,.xlsx,.xlsm,.csv" className="text-sm" onChange={(e) => pick(e.target.files?.[0])} /></div>
          {sheets.length > 1 && (
            <div><label className="label" htmlFor="sheet">Sheet</label>
              <select id="sheet" className="input" value={sheet} onChange={(e) => { setSheet(+e.target.value); clear(); }}>{sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}</select></div>
          )}
          {reading && <span className="text-sm text-[var(--muted)]">Reading file…</span>}
        </div>
        {pdf && (
          <div className="space-y-2 text-sm">
            {pdf.check
              ? <p className={pdf.check.ok ? "text-emerald-700" : "font-semibold text-red-700"}>{pdf.check.text}</p>
              : <p className="text-amber-800">This PDF prints no totals to check against. Look through the lines read before relying on the result.</p>}
            {pdf.bankBook && <p className="text-[var(--muted)]">This is a Tally bank / cash book, so “Debit column is money in” has been ticked.</p>}
            <details>
              <summary className="cursor-pointer font-medium">Lines read from the PDF ({pdf.grid.length - 1})</summary>
              <div className="tablewrap mt-2">
                <table className="table">
                  <thead><tr>{pdf.grid[0].map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
                  <tbody>{pdf.grid.slice(1).map((r, n) => <tr key={n}>{pdf.grid[0].map((_, i) => <td key={i} className={typeof r[i] === "number" ? "text-right tabular-nums" : "max-w-[28rem] whitespace-normal"}>{typeof r[i] === "number" ? fmtNum(r[i] as number) : r[i]}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </details>
          </div>
        )}
        <div className="label">2. Compare with these Exp entries</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {select("mode", "Mode (the bank / cash book)", modes)}
          {select("head", "Head", heads)}
          <div><label className="label" htmlFor="bkg">BkgIDs (comma separated)</label><input id="bkg" className="input" value={f.bkgIds} onChange={(e) => { setF({ ...f, bkgIds: e.target.value }); clear(); }} /></div>
          <div><label className="label" htmlFor="party">Party name contains</label><input id="party" className="input" value={f.party} placeholder="Builder, broker, vendor, client" onChange={(e) => { setF({ ...f, party: e.target.value }); clear(); }} /></div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className="label" htmlFor="days">Dates may differ by (days)</label><input id="days" type="number" min={0} max={60} className="input w-24" value={days} onChange={(e) => { setDays(+e.target.value); clear(); }} /></div>
          <div><label className="label" htmlFor="amt">A single Amount column means</label>
            <select id="amt" className="input" value={amountIs} onChange={(e) => { setAmountIs(e.target.value as StatementOptions["amountIs"]); clear(); }}><option value="either">Receipt or payment (party statement)</option><option value="in">Money received</option><option value="out">Money paid</option></select></div>
          <label className="flex h-8 items-center gap-1.5 text-sm"><input type="checkbox" checked={debitIsIn} onChange={(e) => { setDebitIsIn(e.target.checked); clear(); }} /> Debit column is money in (Tally bank book)</label>
          <button className="btn btn-primary" disabled={pending || reading || !sheets.length} onClick={go}>Reconcile</button>
          {pending && <span className="text-sm text-[var(--muted)]">Matching…</span>}
        </div>
        {read && <p className="text-sm text-[var(--muted)]">{read}</p>}
      </div>
      {msg && <div className="card border-red-300 bg-red-50 text-sm text-red-800">{msg}</div>}
      {result && <ResultView result={result} fileName="Statement-reco" tick={{
        sheet: NOT_IN_EXP, ticked, done: added, onTick: tickRows,
        below: (
          <div className="card space-y-2 text-sm">
            {eitherWay
              ? <p className="text-amber-800">This statement has one Amount column, so money in and money out cannot be told apart. Choose “Money received” or “Money paid” above and reconcile again to add lines to Exp.</p>
              : <>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold">{ticked.size} ticked</span>
                  <button className="btn btn-primary" disabled={!ticked.size || adding} onClick={() => addLines(false)}>Add ticked lines to Exp</button>
                  {billing && <label className="flex items-center gap-1.5">GST % included in the amount <input type="number" min={0} max={50} className="input w-20" value={gstRate} onChange={(e) => { setGstRate(+e.target.value); setAsked(null); }} /></label>}
                  {billing && <label className="flex items-center gap-1.5">TDS % of Gross <input type="number" min={0} max={50} step="0.1" className="input w-20" value={tdsRate} onChange={(e) => { setTdsRate(+e.target.value); setAsked(null); }} /></label>}
                  <span className="text-[var(--muted)]">Date, amount, receipt / payment, narration and {billing ? "Bill No" : "Chq / UTR no."} come from the statement{billing ? ", the amount is split into Gross and GST, TDS is worked out and Head is Brokerage Recd" : ""}{f.mode ? `, Mode is ${f.mode}` : ", Mode is left blank"}. {billing ? "Emp" : "Head, Emp"} and the other details are left blank: fill them on the Exp page (Data exceptions lists what is missing).</span>
                </div>
                {asked && (
                  <div className={`space-y-2 rounded border p-3 ${asked.ok ? "border-sky-300 bg-sky-50" : "border-red-300 bg-red-50 text-red-800"}`}>
                    {asked.errors.map((e) => <div key={e}>{e}</div>)}
                    {asked.warnings.map((w) => <div key={w} className="text-amber-800">{w}</div>)}
                    {asked.ok && <>
                      <div>{asked.direct ? `${asked.count} new Exp entr${asked.count === 1 ? "y" : "ies"} will be added now.` : `${asked.count} new Exp entr${asked.count === 1 ? "y" : "ies"} will be sent to the Master for approval.`}{asked.warnings.length > 0 && " Some look like entries already in Exp (see above); untick those if they are the same."}</div>
                      <button className="btn btn-primary" disabled={adding} onClick={() => addLines(true)}>{asked.direct ? `Yes, add ${asked.count}` : `Yes, send ${asked.count} for approval`}</button>
                    </>}
                  </div>
                )}
                {adding && <span className="text-[var(--muted)]">Working…</span>}
                {outcome && <div className={outcome.ok ? "text-emerald-700" : "text-red-700"}>{[...outcome.done, ...outcome.errors].map((x) => <div key={x}>{x}</div>)}</div>}
              </>}
          </div>
        ),
      }} />}
    </div>
  );
}
