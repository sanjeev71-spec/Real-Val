import "server-only";
import { getDb, schema as s } from "@/lib/db";
import { computedBookings } from "@/lib/data";
import { text, upper, type Result } from "./grid";
import { reconcileOps, type OpsBooking, type OpsReceipt } from "./ops";
import { reconcile, type ExpLine, type StLine } from "./statement";

export interface ExpFilter { mode?: string; head?: string; bkgIds?: string; party?: string }

/** Modes and heads actually used on Exp entries, for the filters. */
export async function expChoices() {
  const db = await getDb();
  const rows = await db.select({ mode: s.expEntries.mode, head: s.expEntries.head }).from(s.expEntries);
  const list = (f: (r: (typeof rows)[number]) => string | null) => [...new Set(rows.map((r) => text(f(r))).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return { modes: list((r) => r.mode), heads: list((r) => r.head) };
}

export async function reconcileExp(lines: StLine[], f: ExpFilter, days: number): Promise<Result> {
  const mode = text(f.mode).toLowerCase(), head = text(f.head).toLowerCase(), party = text(f.party).toLowerCase();
  const ids = new Set(upper(f.bkgIds).split(/[\s,;]+/).filter(Boolean));
  if (!mode && !head && !party && !ids.size) throw new Error("Choose a Mode, a Head, BkgIDs or a party name, so the statement is compared with the right Exp entries.");
  const db = await getDb();
  const [rows, bookings] = await Promise.all([db.select().from(s.expEntries), db.select({ id: s.bookings.bkgId, data: s.bookings.data }).from(s.bookings)]);
  const clients = new Map(bookings.map((b) => [b.id.toUpperCase(), text(b.data.Client)]));
  const exp: ExpLine[] = [];
  for (const e of rows) {
    if (mode && text(e.mode).toLowerCase() !== mode) continue;
    if (head && text(e.head).toLowerCase() !== head) continue;
    if (ids.size && !ids.has(upper(e.bkgId))) continue;
    const client = clients.get(upper(e.bkgId)) ?? "";
    if (party && ![e.narration, e.remarks, e.emp, e.relatedEmpName, client].some((v) => text(v).toLowerCase().includes(party))) continue;
    exp.push({
      doc: text(e.docNo) || `#${e.id}`, payDate: text(e.payDate), valueDate: text(e.valueDate), head: text(e.head), mode: text(e.mode),
      narration: text(e.narration), rp: text(e.rp), gross: e.gross ?? 0, gst: e.gst ?? 0, tds: e.tds ?? 0, ref: text(e.instrNo), bkgId: text(e.bkgId), client, emp: text(e.emp), billNo: text(e.billNo),
    });
  }
  const chosen = [f.mode && `Mode ${f.mode}`, f.head && `Head ${f.head}`, ids.size && `BkgID ${[...ids].join(", ")}`, f.party && `Party "${f.party}"`].filter(Boolean).join(", ");
  return reconcile(lines, exp, { days, title: `Statement vs Exp (${chosen})`, billing: mode === "billing" });
}

export async function reconcileOperations(file: { bookings: OpsBooking[]; receipts: OpsReceipt[] }, filter: { builder?: string; erps?: string[] }): Promise<Result> {
  const db = await getDb();
  const [bk, rows] = await Promise.all([computedBookings(), db.select().from(s.expEntries)]);
  return reconcileOps(
    file,
    {
      bookings: bk.map((b) => ({ bkgId: text(b.BkgID), erp: text(b.ERPID), client: text(b.Client), project: text(b.Project), builder: text(b.Builder), unit: text(b.UnitNo), director: text(b.Director), status: text(b.FormStatus) })),
      receipts: rows.filter((e) => text(e.head).toLowerCase() === "recd from client").map((e) => ({
        doc: text(e.docNo), bkgId: text(e.bkgId), mode: text(e.mode), rp: text(e.rp), amount: (e.gross ?? 0) + (e.gst ?? 0), no: text(e.instrNo), chqDate: text(e.instrDate), payDate: text(e.payDate),
      })),
    },
    filter,
  );
}
