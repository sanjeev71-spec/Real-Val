"use client";
import { useState, useTransition } from "react";
import { applyHrAction, compareHrAction, discardHrAction, restoreHrAction, type HrApplied, type HrView } from "@/app/hr-sync/actions";
import { APP, HR_SHEET, headerScore, hrBatches, reviewSheets, type HrItem, type HrKind, type HrRow } from "@/lib/hrSync";

const KINDS: [HrKind, string][] = [["new", "New joiners"], ["exit", "Exits"], ["rejoin", "Rejoins"], ["change", "Head, designation, department or branch"], ["correct", "Personal details"]];

/** A cell as plain text / number: dates as yyyy-mm-dd, formulas as their result, errors blank. */
function plain(v: unknown): unknown {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v !== "object") return v;
  const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[]; error?: string };
  if (o.richText) return o.richText.map((t) => t.text).join("");
  if ("result" in o) return plain(o.result);
  if (o.text !== undefined) return plain(o.text);
  return "";
}

/** Reads the employee sheet: "${HR_SHEET}" when present, else the sheet whose headings look most like an employee list; the heading row may be any of the first 15 rows. */
async function readHr(file: File): Promise<{ rows: HrRow[]; where: string }> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const cellsOf = (ws: (typeof wb.worksheets)[number], n: number) => { const h: string[] = []; ws.getRow(n).eachCell({ includeEmpty: true }, (c, i) => (h[i] = String(plain(c.value)).trim())); return h; };
  let best: { ws: (typeof wb.worksheets)[number]; row: number; score: number } | null = null;
  for (const ws of wb.worksheets) {
    for (let n = 1; n <= Math.min(15, ws.rowCount); n++) {
      const score = headerScore(cellsOf(ws, n).filter(Boolean)) + (ws.name.trim().toLowerCase() === HR_SHEET.toLowerCase() ? 100 : 0);
      if (score > 100 * Number(ws.name.trim().toLowerCase() === HR_SHEET.toLowerCase()) && (!best || score > best.score)) best = { ws, row: n, score };
    }
  }
  if (!best) throw new Error("No sheet with an employee code heading (Emp Code, Employee Code, Emp ID ...) was found in the first 15 rows");
  const { ws, row } = best;
  const header = cellsOf(ws, row);
  const rows: HrRow[] = [];
  ws.eachRow((r, n) => {
    if (n <= row) return;
    const o: HrRow = {};
    header.forEach((h, i) => { if (h) o[h] = plain(r.getCell(i).value); });
    if (Object.values(o).some((v) => String(v).trim())) rows.push(o);
  });
  return { rows, where: `sheet "${ws.name}", headings on row ${row}` };
}

const firstOfMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; };

export function HrSync() {
  const [rows, setRows] = useState<HrRow[]>([]);
  const [view, setView] = useState<HrView | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [effectiveFrom, setEffective] = useState(firstOfMonth);
  const [asCorrection, setAsCorrection] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<HrApplied | null>(null);
  const [busy, start] = useTransition();
  const [progress, setProgress] = useState("");
  const [where, setWhere] = useState("");

  const compare = async (next: HrRow[]) => {
    const r = await compareHrAction(next);
    if (r.ok) { setView(r.view); setPicked(new Set()); }
    else setMessage(r.message);
  };
  const choose = (file: File | undefined) => {
    if (!file) return;
    setMessage(""); setResult(null); setView(null);
    start(async () => {
      try { const { rows: next, where: w } = await readHr(file); setRows(next); setWhere(w); await compare(next); }
      catch (e) { setMessage((e as Error).message); }
    });
  };
  const toggle = (keys: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const k of keys) if (on) n.add(k); else n.delete(k); return n; });
  const netMsg = "Network dropped while talking to the server - nothing was lost. Please try again.";
  const discard = (item: HrItem) => start(async () => {
    try {
      const discarded = await discardHrAction(item);
      toggle([item.key], false);
      setView((v) => v && { ...v, discarded, items: v.items.filter((i) => i.key !== item.key), hidden: v.hidden + 1 });
    } catch { setMessage(netMsg); }
  });
  const restore = (key: string) => start(async () => {
    try { await restoreHrAction(key); await compare(rows); } catch { setMessage(netMsg); }
  });
  // saved a few employees at a time: one long request is cut off by the server (504)
  const apply = () => start(async () => {
    setMessage(""); setResult(null);
    const batches = hrBatches(view!.items.filter((i) => picked.has(i.key)));
    const total = batches.reduce((a, b) => a + b.length, 0);
    const out: HrApplied = { done: [], errors: [] };
    let sent = 0;
    try {
      for (const keys of batches) {
        setProgress(`Saving… ${sent} of ${total} line(s) done. Keep this page open.`);
        const r = await applyHrAction(rows, keys, { effectiveFrom, designationAsCorrection: asCorrection });
        out.done.push(...r.done); out.errors.push(...r.errors);
        setResult({ done: [...out.done], errors: [...out.errors] });
        sent += keys.length;
      }
    } catch {
      setMessage(`The server stopped answering after ${sent} of ${total} line(s). The list below shows what is still pending; tick and approve again.`);
    }
    setProgress("");
    try { await compare(rows); } catch { setMessage("Could not refresh the list - choose the file again."); }
  });

  const download = () => start(async () => {
    try { await buildDownload(); } catch { setMessage(netMsg); }
  });
  const buildDownload = async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    for (const sheet of reviewSheets(view!)) {
      const ws = wb.addWorksheet(sheet.name, { views: [{ state: "frozen", ySplit: 1 }] });
      ws.addRows(sheet.rows);
      ws.getRow(1).font = { bold: true };
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.rows[0].length } };
      ws.columns.forEach((col, i) => (col.width = Math.min(60, Math.max(10, ...sheet.rows.map((r) => (r[i] ?? "").length + 2)))));
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()]));
    a.download = `HR sync review ${new Date().toLocaleDateString("en-CA")}.xlsx`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4">
      <section className="card space-y-2">
        <input type="file" accept=".xlsx" aria-label="HR MIS file" disabled={busy} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
        {busy && <p className="text-sm text-[var(--muted)]">{progress || "Working…"}</p>}
        {message && <p className="text-sm text-red-700">{message}</p>}
        {view && <p className="text-sm">{view.counts.hrRows} HR rows, {view.counts.hrCodes} employee codes ({view.counts.hrActive} Active), {view.counts.matched} matched with Emp. <b>{view.items.length} difference(s)</b>{view.hidden > 0 && `, ${view.hidden} discarded line(s) hidden`}.</p>}
        {view && (
          <details className="text-sm" open={view.mapping.fields.some((f) => f.header && f.header.trim().toLowerCase() !== f.field.toLowerCase())}>
            <summary>Columns read from HR&apos;s file ({where})</summary>
            <table className="mt-1 text-sm"><tbody>
              {view.mapping.fields.map((f) => <tr key={f.field}><td className="pr-4 text-[var(--muted)]">{f.field}</td><td className={f.header ? "" : "text-[var(--muted)]"}>{f.header || "not in the file"}</td></tr>)}
            </tbody></table>
            {view.mapping.unused.length > 0 && <p className="mt-1 text-[var(--muted)]">Not used: {view.mapping.unused.join(", ")}</p>}
          </details>
        )}
        {view && <button className="btn" disabled={busy} onClick={download}>Download review list (Excel): differences, checks with HR, head / director codes</button>}
      </section>
      {result && (
        <section className="card text-sm">
          {result.done.map((d, n) => <p key={n} className="text-green-800">Applied — {d}</p>)}
          {result.errors.map((d) => <p key={d} className="text-red-700">{d}</p>)}
        </section>
      )}
      {view && view.items.length > 0 && (
        <section className="card flex flex-wrap items-center gap-4 text-sm">
          <label>Changes take effect from (unless the line shows its own date) <input type="date" className="input" value={effectiveFrom} onChange={(e) => setEffective(e.target.value)} /></label>
          <label><input type="checkbox" checked={asCorrection} onChange={(e) => setAsCorrection(e.target.checked)} /> Treat designation / department as corrections (no new history row)</label>
          <button className="btn btn-primary" disabled={busy || !picked.size} onClick={apply}>Approve {picked.size} ticked line(s)</button>
        </section>
      )}
      {view && KINDS.map(([kind, label]) => {
        const lines = view.items.filter((i) => i.kind === kind);
        if (!lines.length) return null;
        const keys = lines.map((l) => l.key);
        return (
          <section key={kind} className="card space-y-2">
            <h2 className="h2">{label} — {lines.length}</h2>
            <div className="max-h-[28rem] overflow-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left">
                  <th><input type="checkbox" aria-label={`Tick all: ${label}`} checked={keys.every((k) => picked.has(k))} onChange={(e) => toggle(keys, e.target.checked)} /></th>
                  <th>Employee</th><th>Field</th><th>Now in {APP}</th><th>HR sheet</th><th />
                </tr></thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.key} className="align-top">
                      <td><input type="checkbox" aria-label={`Tick ${l.name} ${l.field}`} checked={picked.has(l.key)} onChange={(e) => toggle([l.key], e.target.checked)} /></td>
                      <td className="pr-3">{l.name}~{l.code}</td><td className="pr-3">{l.field}</td>
                      <td className="pr-3 text-[var(--muted)]">{l.from}</td><td className="pr-3">{l.to.split("~")[0]}{typeof l.cells["Effective From"] === "string" && l.kind === "change" && <span className="text-xs text-[var(--muted)]"> from {String(l.cells["Effective From"]).split("-").reverse().join("-")}</span>}</td>
                      <td><button className="text-xs underline" disabled={busy} onClick={() => discard(l)}>Discard</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      {view && view.gaps.length > 0 && (
        <section className="card space-y-1 text-sm">
          <h2 className="h2">Head / director codes not in Emp — {view.gaps.length}</h2>
          <div className="max-h-64 overflow-auto">{view.gaps.map((g) => <p key={[g.source, g.code, g.column, g.missing].join("|")}>{g.source}: {g.name}~{g.code} · {g.column} {g.missing}{g.given && ` (${g.given})`}</p>)}</div>
        </section>
      )}
      {view && view.issues.length > 0 && (
        <section className="card space-y-1 text-sm">
          <h2 className="h2">To sort out with HR — {view.issues.length}</h2>
          <div className="max-h-64 overflow-auto">{view.issues.map((i) => <p key={i}>{i}</p>)}</div>
        </section>
      )}
      {view && view.discarded.length > 0 && (
        <details className="card text-sm">
          <summary>Discarded lines — {view.discarded.length}</summary>
          {view.discarded.map((d) => <p key={d.key}>{d.name}~{d.code} · {d.field} · {d.to.split("~")[0]} ({d.at}) <button className="text-xs underline" disabled={busy} onClick={() => restore(d.key)}>Restore</button></p>)}
        </details>
      )}
    </div>
  );
}
