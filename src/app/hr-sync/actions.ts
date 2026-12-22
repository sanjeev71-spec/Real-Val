"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import * as ch from "@/lib/changes";
import { currentPeriods, getSetting, setSetting } from "@/lib/data";
import { checkEmpUpload } from "@/lib/empUpload";
import { codeGaps, compareHr, hrUploadRows, type CodeGap, type HrApplyOptions, type HrComparison, type HrItem, type HrRow } from "@/lib/hrSync";

const DISCARDED = "hr_sync_discarded";
export interface Discarded { key: string; code: string; name: string; field: string; to: string; at: string }
export type HrView = HrComparison & { discarded: Discarded[]; hidden: number; gaps: CodeGap[] };

async function master() {
  return requireUser(["master"]);
}
async function discardedList(): Promise<Discarded[]> {
  const v = await getSetting(DISCARDED);
  return v ? (JSON.parse(v) as Discarded[]) : [];
}
async function compare(rows: HrRow[]): Promise<HrView> {
  if (!Array.isArray(rows) || !rows.length || rows.length > 5000) throw new Error("No HR rows were read from the file");
  const all = currentPeriods((await ch.empCtx()).rows);
  const res = compareHr(rows, all);
  const discarded = await discardedList();
  const gone = new Set(discarded.map((d) => d.key));
  const items = res.items.filter((i) => !gone.has(i.key));
  return { ...res, items, discarded, hidden: res.items.length - items.length, gaps: codeGaps(rows, all) };
}

export async function compareHrAction(rows: HrRow[]): Promise<{ ok: true; view: HrView } | { ok: false; message: string }> {
  await master();
  try { return { ok: true, view: await compare(rows) }; }
  catch (e) { return { ok: false, message: (e as Error).message }; }
}

export async function discardHrAction(item: HrItem): Promise<Discarded[]> {
  await master();
  const list = (await discardedList()).filter((d) => d.key !== item.key);
  list.push({ key: item.key, code: item.code, name: item.name, field: item.field, to: item.to, at: new Date().toISOString().slice(0, 10) });
  await setSetting(DISCARDED, JSON.stringify(list));
  return list;
}

export async function restoreHrAction(key: string): Promise<Discarded[]> {
  await master();
  const list = (await discardedList()).filter((d) => d.key !== key);
  await setSetting(DISCARDED, JSON.stringify(list));
  return list;
}

export interface HrApplied { done: string[]; errors: string[] }

/** Applies the approved lines through the Emp upload (same checks, same change log): New, then corrections, changes, exits, rejoins. */
export async function applyHrAction(rows: HrRow[], keys: string[], opt: HrApplyOptions): Promise<HrApplied> {
  const user = await master();
  const out: HrApplied = { done: [], errors: [] };
  try {
    const picked = new Set(keys);
    const items = (await compare(rows)).items.filter((i) => picked.has(i.key));
    if (items.some((i) => i.kind === "change") && !/^\d{4}-\d{2}-\d{2}$/.test(opt.effectiveFrom)) return { done: [], errors: ["Set the effective date for the changes"] };
    for (const group of hrUploadRows(items, opt)) {
      for (let at = 0; at < group.rows.length; at += 300) {
        const res = await checkEmpUpload(group.rows.slice(at, at + 300));
        for (const r of res.rows) if (Object.keys(r.errors).length) out.errors.push(`${group.action} ${r.emp}: ${Object.entries(r.errors).map(([k, v]) => `${k}: ${v}`).join("; ")}`);
        if (!res.items.length) continue;
        const saved = await ch.requestEmpUpload(user, `HR sync - ${group.action}`, res.items);
        if (saved.ok) out.done.push(`${group.action}: ${res.items.length} employee(s)`);
        else out.errors.push(`${group.action}: ${saved.message ?? "could not save"}`);
      }
    }
  } catch (e) {
    out.errors.push((e as Error).message);
  }
  revalidatePath("/", "layout");
  return out;
}
