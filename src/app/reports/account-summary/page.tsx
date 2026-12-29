import { Fragment } from "react";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ModePicker } from "@/components/ModePicker";
import { accountSummary, allModes, periodText } from "@/lib/accountSummary";
import { getDb, schema as s } from "@/lib/db";
import { fmtNum } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const num = (v: number) => (Math.abs(v) < 0.5 ? "-" : v < 0 ? `(${fmtNum(Math.round(-v))})` : fmtNum(Math.round(v)));

export default async function AccountSummaryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser(["master", "admin"]);
  const q = await searchParams;
  const db = await getDb();
  const e = s.expEntries;
  const entries = await db.select({ payDate: e.payDate, valueDate: e.valueDate, mode: e.mode, head: e.head, rp: e.rp, gross: e.gross }).from(e);
  const one = (k: string) => [q[k] ?? []].flat()[0];
  const chosen = [q.mode ?? []].flat();
  const r = accountSummary(entries, { from: one("from"), to: one("to"), basis: one("basis"), modes: chosen });
  const qs = new URLSearchParams([...Object.entries({ from: r.from, to: r.to, basis: r.basis === "pay" ? "pay" : "" }).filter(([, v]) => v), ...chosen.map((m) => ["mode", m])]).toString();
  const row = (label: string, values: number[], strong = false) => (
    <tr className={strong ? "font-semibold" : ""}>
      <td className="sticky left-0 bg-white">{label}</td>
      {values.map((v, i) => <td key={r.modes[i]} className={`text-right ${v <= -0.5 ? "text-red-700" : ""}`}>{num(v)}</td>)}
    </tr>
  );

  return (
    <div className="annexure space-y-4">
      <div className="no-print flex flex-wrap items-start gap-3">
        <div>
          <h1 className="h1">Mode Wise Summary</h1>
          <p className="text-sm text-[var(--muted)]">
            One column for each Exp Mode. Leave the dates blank for everything to date. With a From date, all entries before it make the opening balance.
            Under each account head, receipts are plain and payments are in brackets. Amounts are Gross.
          </p>
        </div>
        <a className="btn ml-auto" href={`/api/export/account-summary${qs ? `?${qs}` : ""}`}>Download Excel</a>
      </div>

      <form method="get" className="no-print card flex flex-wrap items-end gap-3 py-3" key={qs}>
        <div><label className="label" htmlFor="from">From date</label><input id="from" type="date" name="from" className="input" defaultValue={r.from} /></div>
        <div><label className="label" htmlFor="to">To date</label><input id="to" type="date" name="to" className="input" defaultValue={r.to} /></div>
        <div><label className="label" htmlFor="basis">Date used</label>
          <select id="basis" name="basis" className="input" defaultValue={r.basis}><option value="value">ValueDate</option><option value="pay">PayDate</option></select></div>
        {qs && <Link className="btn" href="/reports/account-summary">Reset</Link>}
        <span className="text-sm text-[var(--muted)]">{periodText(r)}</span>
        <ModePicker modes={allModes(entries)} chosen={chosen} />
      </form>

      {r.noSide + r.undated > 0 && (
        <p className="text-sm text-[var(--muted)]">
          Left out: {[r.noSide && `${r.noSide} entries not marked Receipt or Payment`, r.undated && `${r.undated} entries without a date`].filter(Boolean).join(", ")}.
        </p>
      )}

      {r.modes.length === 0 ? <div className="card text-sm text-[var(--muted)]">No entries to show.</div> : (
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th className="sticky left-0">Mode</th>{r.modes.map((m) => <th key={m} className="text-right">{m}</th>)}</tr></thead>
            <tbody>
              {row("Op. Balance", r.opening)}
              {row("Receipt", r.receipt)}
              {row("Payment", r.payment)}
              {row("Cl. Balance", r.closing, true)}
              <tr><td className="sticky left-0 bg-white pt-5 font-semibold">Account Head</td><td colSpan={r.modes.length} /></tr>
              {r.heads.map((h) => <Fragment key={h.head}>{row(h.head, h.amounts)}</Fragment>)}
              {row("Total", r.total, true)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
