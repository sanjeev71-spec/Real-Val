import "server-only";
// Undo a rejoin entered by mistake: remove the history rows after the break and set the exit date of the row before it.
import { eq, inArray } from "drizzle-orm";
import { getDb, schema as s, type DB } from "./db";
import { resyncEmployees } from "./empSync";
import { rejoinPlan } from "./rejoinPlan";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
interface Period { from: string; to: string | null; reportingHead: string }
export type UndoRejoinResult =
  | { ok: true; applied: boolean; emp: string; keepFrom: string; oldExit: string; newExit: string; removed: Period[]; blocks: string[]; notes: string[] }
  | { ok: false; message: string };

const codeOf = (v: unknown) => (typeof v === "string" ? (v.split("~")[1] ?? "").trim().toLowerCase() : "");
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const show = (iso: string) => iso.split("-").reverse().join("-");
const some = (l: string[]) => l.slice(0, 8).join(", ") + (l.length > 8 ? ` and ${l.length - 8} more` : "");

/** Preview (apply = false) or apply. Master only (checked by the caller). */
export async function undoRejoin(codeIn: string, exitDate: string, apply: boolean, userId: number | null): Promise<UndoRejoinResult> {
  const code = codeIn.trim().toLowerCase();
  if (!code) return { ok: false, message: "Employee not found." };
  if (!isDate(exitDate)) return { ok: false, message: "Enter the correct exit date (last working day)." };
  const db = await getDb();

  const run = async (tx: Tx | DB): Promise<UndoRejoinResult> => {
    const all = await tx.select().from(s.employees);
    const mine = all.filter((r) => codeOf(r.emp) === code);
    if (!mine.length) return { ok: false, message: "Employee not found." };
    const plan = rejoinPlan(mine);
    if (!plan) return { ok: false, message: "This employee has no rejoin to undo (there is no break in their history)." };
    const { keep, remove } = plan;
    if (exitDate < keep.changeDateFrom) return { ok: false, message: `The exit date cannot be before the start of the row that stays (${show(keep.changeDateFrom)}).` };
    const start = remove[0].changeDateFrom;

    // anything that relies on the removed rows stops the change
    const blocks: string[] = [], notes: string[] = [];
    const team = [...new Set(all.filter((r) => codeOf(r.emp) !== code && codeOf(r.reportingHead) === code && (r.changeDateTo === null || r.changeDateTo >= start)).map((r) => r.emp))];
    if (team.length) blocks.push(`These people report to them after the rejoining date: ${some(team)}. Move them to another head first.`);
    const uses = (await tx.select({ data: s.bookings.data }).from(s.bookings)).map((b) => b.data as Record<string, unknown>)
      .filter((d) => Object.values(d).some((v) => codeOf(v) === code) && String(d.BkgLoginDate ?? "") >= start).map((d) => String(d.BkgID));
    if (uses.length) blocks.push(`These bookings are theirs from the rejoining date on: ${some(uses)}. The rejoin looks real, or the bookings need another employee first.`);
    const pending = (await tx.select({ id: s.changeRequests.id, data: s.changeRequests.data }).from(s.changeRequests).where(inArray(s.changeRequests.status, ["pending", "returned"])))
      .filter((c) => JSON.stringify(c.data).toLowerCase().includes(`~${code}"`) || String((c.data as Record<string, unknown>).code ?? "").toLowerCase() === code);
    if (pending.length) blocks.push(`Changes naming this employee are waiting for approval (${some(pending.map((c) => `#${c.id}`))}). Approve or reject them first.`);
    const exp = (await tx.select({ emp: s.expEntries.emp, rel: s.expEntries.relatedEmpName, doc: s.expEntries.docNo, paid: s.expEntries.payDate }).from(s.expEntries))
      .filter((x) => (codeOf(x.emp) === code || codeOf(x.rel) === code) && (x.paid ?? "") >= start);
    if (exp.length) notes.push(`Exp entries dated on or after the rejoining date stay as they are; check them: ${some(exp.map((x) => String(x.doc)))}.`);

    const out = {
      ok: true as const, applied: false, emp: keep.emp, keepFrom: keep.changeDateFrom, oldExit: keep.changeDateTo!, newExit: exitDate,
      removed: remove.map((r) => ({ from: r.changeDateFrom, to: r.changeDateTo, reportingHead: r.reportingHead })), blocks, notes,
    };
    if (!apply) return out;
    if (blocks.length) return { ok: false, message: blocks.join(" ") };
    await tx.delete(s.employees).where(inArray(s.employees.id, remove.map((r) => r.id)));
    await tx.update(s.employees).set({ changeDateTo: exitDate, exitDate, status: "Inactive" }).where(eq(s.employees.id, keep.id));
    await resyncEmployees(tx);
    // the removed rows are kept whole in the audit log, so they can be put back
    await tx.insert(s.auditLog).values({ userId, action: "emp.undo_rejoin", detail: { emp: keep.emp, keptRow: keep.id, oldExit: keep.changeDateTo, newExit: exitDate, removed: remove } });
    return { ...out, applied: true };
  };
  return apply ? db.transaction((tx) => run(tx)) : run(db);
}
