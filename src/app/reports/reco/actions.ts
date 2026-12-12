"use server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { bumpData } from "@/lib/cache";
import { checkExpUpload } from "@/lib/bulkExp";
import { requestExpUpload } from "@/lib/changes";
import { getDb, schema as s } from "@/lib/db";
import { COMPANY } from "@/lib/company";
import { reconcileExp, reconcileOperations, type ExpFilter } from "@/lib/reco/live";
import type { Result } from "@/lib/reco/grid";
import type { OpsBooking, OpsReceipt } from "@/lib/reco/ops";
import type { StLine } from "@/lib/reco/statement";
import { text } from "@/lib/reco/grid";
import { billKey, billOf } from "@/lib/reco/statement";

export type RecoReply = { ok: true; result: Result } | { ok: false; message: string };

const run = async (f: () => Promise<Result>): Promise<RecoReply> => {
  try { return { ok: true, result: await f() }; } catch (e) { return { ok: false, message: e instanceof Error ? e.message : "Could not reconcile" }; }
};

export async function statementRecoAction(lines: StLine[], filter: ExpFilter, days: number): Promise<RecoReply> {
  await requireUser(["master", "admin"]);
  return run(() => reconcileExp(lines, filter, Math.min(60, Math.max(0, Math.round(days) || 0))));
}

export async function opsRecoAction(file: { bookings: OpsBooking[]; receipts: OpsReceipt[] }, filter: { builder?: string; erps?: string[] }): Promise<RecoReply> {
  await requireUser(["master", "admin"]);
  if (COMPANY.key !== "trpl") return { ok: false, message: "The Operations file belongs to TRPL." };
  return run(() => reconcileOperations(file, filter));
}

// ---- statement lines that are not in Exp: add them to Exp with Head, Emp and the rest left blank (the Data exceptions list shows what is missing)
export interface AddLine { row: number; date: string; particulars: string; ref: string; value: number }
export interface AddReply { ok: boolean; count: number; direct: boolean; errors: string[]; warnings: string[]; done: string[] }
const SOURCE = "Statement reconciliation: ";
const MAX_ADD = 500;
const BILLING_HEAD = "Brokerage Recd"; // the head of a bill raised; can be changed on the Exp entry

export async function addStatementLinesAction(lines: AddLine[], o: { mode: string; fileName: string; gstRate?: number; tdsRate?: number }, commit: boolean): Promise<AddReply> {
  const user = await requireUser(["master", "admin"]);
  const direct = user.role === "master";
  const errors: string[] = [], warnings: string[] = [], done: string[] = [];
  const out = (count = 0): AddReply => ({ ok: errors.length === 0, count, direct, errors, warnings, done });
  try {
    if (!lines.length) { errors.push("Tick at least one line."); return out(); }
    if (lines.length > MAX_ADD) { errors.push(`Tick at most ${MAX_ADD} lines at a time.`); return out(); }
    const mode = text(o.mode);
    const source = text(o.fileName).slice(0, 80);
    const billing = mode.toLowerCase() === "billing";
    const pct = (v: unknown) => (billing ? Math.min(50, Math.max(0, Number(v) || 0)) : 0);
    const rate = pct(o.gstRate), tdsRate = pct(o.tdsRate);
    const raw = lines.map((l) => {
      // the statement amount includes GST: Gross to the rupee, GST is the rest, so the two always add up to the amount
      const total = Math.round(Math.abs(l.value) * 100) / 100;
      const gross = rate ? Math.round((total * 100) / (100 + rate)) : total;
      return {
        PayDate: l.date, ValueDate: l.date, Mode: mode, "R/P": l.value < 0 ? "Payment" : "Receipt", Gross: gross, GST: rate ? Math.round((total - gross) * 100) / 100 : "",
        TDS: tdsRate ? Math.round((gross * tdsRate) / 100) : "", ...(billing ? { Head: BILLING_HEAD } : {}),
        Narration: text(l.particulars).slice(0, 250), Remarks: `Added from statement ${source} (row ${l.row})`,
        ...(billing ? { "Bill No": text(l.ref).slice(0, 60) } : { "Chq/UTR No": text(l.ref).slice(0, 60) }),
      };
    });
    const checked = await checkExpUpload(raw, { allowAdd: true, allowUpdate: false });
    for (const r of checked.rows) {
      const bad = Object.entries(r.errors);
      if (bad.length) errors.push(`Statement row ${lines[r.row - 2]?.row}: ${bad.map(([k, v]) => `${k}: ${v}`).join(" · ")}`);
    }
    // entries already in Exp for the same day, amount and direction
    const db = await getDb();
    const days = [...new Set(lines.map((l) => l.date))];
    const same = await db.select({ doc: s.expEntries.docNo, id: s.expEntries.id, date: s.expEntries.payDate, gross: s.expEntries.gross, gst: s.expEntries.gst, rp: s.expEntries.rp, mode: s.expEntries.mode }).from(s.expEntries).where(inArray(s.expEntries.payDate, days));
    for (const l of lines) {
      const hit = same.find((e) => e.date === l.date && Math.abs((e.gross ?? 0) + (e.gst ?? 0) - Math.abs(l.value)) < 1 && text(e.rp).toLowerCase() === (l.value < 0 ? "payment" : "receipt") && (!mode || text(e.mode).toLowerCase() === mode.toLowerCase()));
      if (hit) warnings.push(`Statement row ${l.row} (${l.date}, ${Math.abs(l.value).toLocaleString("en-IN")}) looks like ${hit.doc || `entry ${hit.id}`}, which is already in Exp.`);
    }
    if (billing) {
      const booked = new Map((await db.select({ doc: s.expEntries.docNo, billNo: s.expEntries.billNo }).from(s.expEntries)
        .where(sql`lower(${s.expEntries.mode}) = 'billing'`)).map((e) => [billKey(billOf(e.billNo, e.doc)), e.doc]));
      for (const l of lines) {
        const k = billKey(l.ref);
        if (k.length >= 3 && booked.has(k)) warnings.push(`Statement row ${l.row}: bill ${text(l.ref)} is already in Exp (${booked.get(k) || "no document number"}).`);
        if (l.value < 0) warnings.push(`Statement row ${l.row} will be added as a Payment. If it is a bill raised, change the Debit column tick and reconcile again.`);
      }
    }
    if (!commit) { done.push(`Checked: ${checked.counts.newLines} new Exp entr${checked.counts.newLines === 1 ? "y" : "ies"} ready.`); return out(checked.counts.newLines); }
    if (errors.length) return out();
    const waiting = await db.select({ id: s.changeRequests.id }).from(s.changeRequests)
      .where(and(eq(s.changeRequests.status, "pending"), sql`starts_with(${s.changeRequests.data}->>'fileName', ${SOURCE})`));
    if (waiting.length) {
      errors.push(`An earlier addition from a statement is waiting for Master approval (change ${waiting.map((w) => `#${w.id}`).join(", ")}). Add these after it is approved or rejected.`);
      return out();
    }
    const r = await requestExpUpload(user, { fileName: `${SOURCE}${source}`, creates: checked.creates, updates: [], adds: checked.adds, merges: [] }, checked.before);
    if (!r.ok) { errors.push(r.message ?? "Could not save"); return out(); }
    done.push(direct ? `${checked.counts.newLines} entr${checked.counts.newLines === 1 ? "y" : "ies"} added to Exp.` : `${checked.counts.newLines} entr${checked.counts.newLines === 1 ? "y" : "ies"} sent to the Master for approval.`);
    bumpData();
    revalidatePath("/", "layout");
    return out(checked.counts.newLines);
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "Could not add the lines");
    return out();
  }
}
