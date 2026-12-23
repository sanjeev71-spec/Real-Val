import "server-only";
// Join history rows that say the same thing (left behind when a change entered by mistake is corrected back).
import { eq, inArray } from "drizzle-orm";
import { getDb, schema as s } from "./db";
import { resyncEmployees } from "./empSync";
import { mergePlan } from "./mergePlan";

export type MergePeriodsResult = { ok: true; removed: number } | { ok: false; message: string };

const codeOf = (v: string) => (v.split("~")[1] ?? "").trim().toLowerCase();

/** Master only (checked by the caller). */
export async function mergePeriods(codeIn: string, userId: number | null): Promise<MergePeriodsResult> {
  const code = codeIn.trim().toLowerCase();
  if (!code) return { ok: false, message: "Employee not found." };
  const db = await getDb();
  return db.transaction(async (tx): Promise<MergePeriodsResult> => {
    const mine = (await tx.select().from(s.employees)).filter((r) => codeOf(r.emp) === code);
    const plan = mergePlan(mine);
    if (!plan.length) return { ok: false, message: "There are no identical back-to-back rows to merge." };

    const ids = new Set(plan.flatMap((g) => [g.keep.id, ...g.remove.map((r) => r.id)]));
    const pending = (await tx.select({ id: s.changeRequests.id, target: s.changeRequests.targetId, entity: s.changeRequests.entity }).from(s.changeRequests).where(inArray(s.changeRequests.status, ["pending", "returned"])))
      .filter((c) => c.entity === "emp" && c.target !== null && ids.has(c.target));
    if (pending.length) return { ok: false, message: `Changes to these rows are waiting for approval (${pending.map((c) => `#${c.id}`).join(", ")}). Approve or reject them first.` };

    for (const g of plan) {
      await tx.delete(s.employees).where(inArray(s.employees.id, g.remove.map((r) => r.id)));
      await tx.update(s.employees).set({ changeDateFrom: g.from }).where(eq(s.employees.id, g.keep.id));
    }
    await resyncEmployees(tx);
    // the rows as they were are kept whole in the audit log, so they can be put back
    await tx.insert(s.auditLog).values({ userId, action: "emp.merge_periods", detail: { emp: plan[0].keep.emp, merged: plan.map((g) => ({ kept: g.keep, removed: g.remove })) } });
    return { ok: true, removed: plan.reduce((a, g) => a + g.remove.length, 0) };
  });
}
