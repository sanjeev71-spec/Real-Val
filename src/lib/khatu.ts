// Khatu annexure: one column per booking (or per group of bookings), its details from Bkg and how its SPD was used, from Exp.
import { inArray, sql } from "drizzle-orm";
import { getDb, schema as s } from "./db";
import { computedBookings } from "./data";
import { COMPANY } from "./company";
import { USAGE_ROWS, type UsageKey } from "./khatuShared";
export { USAGE_ROWS, type UsageKey };

/** "TRPL662, TRPL995+TRPL1002" -> [["TRPL662"], ["TRPL995","TRPL1002"]]. A column may join bookings with + or &. */
export function parseColumns(v: string | undefined): string[][] {
  return (v ?? "").split(/[,;\n]+/).map((c) => [...new Set(c.split(/[+&\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))]).filter((c) => c.length);
}
export const columnsText = (cols: string[][]) => cols.map((c) => c.join("+")).join(", ");

export interface KhatuCol {
  key: string; // "TRPL995+TRPL1002"
  ids: string[];
  found: string[];
  text: Record<string, string>; // BkgLoginDate, FormStatus, Director, Client, Project, BuilderUID, UnitNo, PaymentPlan, BrokerName, RC/RA, CSlab, CSlabType
  num: Record<string, number>; // Area, BSPPSF ... CoRev (PSF fields area-weighted)
  /** Usage worked out from Exp (sachin = what is left of SPD; aman starts at 0). */
  usage: Record<UsageKey, number>;
  otherHeads: Record<string, number>;
}
export interface KhatuData { cols: KhatuCol[]; missing: string[] }

export const TEXT_ROWS = ["BkgLoginDate", "FormStatus", "Director", "BkgID", "Client", "Project", "BuilderUID", "UnitNo", "PaymentPlan"] as const;
export const NUM_ROWS = ["Area", "BSPPSF", "FormRevisedPSF", "NetBSPPSF", "TotalChargesPSF", "TotalCostPSF", "TotalCostAmt"] as const;
const PSF = new Set(["BSPPSF", "FormRevisedPSF", "NetBSPPSF", "TotalChargesPSF", "TotalCostPSF"]);
const SUM_FIELDS = ["Area", "TotalCostAmt", "BrokerAmt", "SPD", "ChqAmt", "TotalRecdAmt", "CoRev"];

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const t = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const ieq = (a: unknown, b: string) => t(a).toLowerCase() === b.toLowerCase();
// money that never passed through SPD: cheques, NOC and billing entries
const NOT_SPD_MODES = ["chq", "noc", "billing", "builder chq"];

export async function khatuData(cols: string[][]): Promise<KhatuData> {
  const all = [...new Set(cols.flat())];
  const rows = (await computedBookings()).filter((r) => all.includes(t(r.BkgID).toUpperCase()));
  const byId = new Map(rows.map((r) => [t(r.BkgID).toUpperCase(), r]));
  const db = await getDb();
  const exp = all.length
    ? await db.select({ bkgId: s.expEntries.bkgId, head: s.expEntries.head, mode: s.expEntries.mode, rp: s.expEntries.rp, gross: s.expEntries.gross })
        .from(s.expEntries).where(inArray(sql`upper(${s.expEntries.bkgId})`, all))
    : [];

  const out: KhatuCol[] = cols.map((ids) => {
    const bks = ids.map((id) => byId.get(id)).filter((b): b is NonNullable<typeof b> => !!b);
    const join = (k: string) => [...new Set(bks.map((b) => (k === "BkgLoginDate" ? t(b[k]).slice(0, 10) : t(b[k]).split("~")[0].trim())).filter(Boolean))].join(", ");
    const text: Record<string, string> = {};
    for (const k of [...TEXT_ROWS, "BrokerName", "RC/RA", "CSlab", "CSlabType"]) text[k] = k === "BkgID" ? bks.map((b) => t(b.BkgID)).join(" + ") : join(k);
    const num: Record<string, number> = {};
    const area = bks.reduce((a, b) => a + n(b.Area), 0);
    for (const k of SUM_FIELDS) num[k] = bks.reduce((a, b) => a + n(b[k]), 0);
    for (const k of PSF) num[k] = area ? bks.reduce((a, b) => a + n(b.Area) * n(b[k]), 0) / area : bks.length ? n(bks[0][k]) : 0;

    const usage: Record<UsageKey, number> = { comm: 0, broker: 0, builder: 0, refund: 0, ft: 0, other: 0, aman: 0, sachin: 0 };
    const otherHeads: Record<string, number> = {};
    let spdGross = 0; // client money received outside Chq, before anything is paid back out
    for (const e of exp) {
      if (!ids.includes(t(e.bkgId).toUpperCase())) continue;
      const mode = t(e.mode).toLowerCase();
      const head = t(e.head);
      const pay = ieq(e.rp, "Payment"), rec = ieq(e.rp, "Receipt");
      const amt = n(e.gross);
      const clientMoney = ieq(head, "Recd From Client") || ieq(head, "Form Revised");
      if (mode === "chq") continue;
      if (clientMoney && rec) { spdGross += amt; continue; }
      if (NOT_SPD_MODES.includes(mode)) continue;
      // in some modes (TRPL: Aman Jain) a Comm Paid line records commission paid out, whichever side it is booked on
      const used = COMPANY.annexCommModes.includes(mode) && ieq(head, "Comm Paid") ? amt : pay ? amt : rec ? -amt : 0;
      if (used === 0) continue;
      if (mode === "ft") usage.ft += used;
      else if (ieq(head, "Comm Paid")) usage.comm += used;
      else if (ieq(head, "Outside Broker")) usage.broker += used;
      else if (clientMoney || ieq(head, "Builder Deposit") || ieq(head, "Cost Adjusted")) usage.builder += used;
      else if (ieq(head, "Refund") || ieq(head, "Client Discount")) usage.refund += used;
      else if (rec) continue; // other money coming in (brokerage etc.) is not a use of SPD
      else { usage.other += used; otherHeads[head || "(no head)"] = (otherHeads[head || "(no head)"] ?? 0) + used; }
    }
    num.SPDNet = num.SPD; // as in Bkg (client money paid back out already taken off)
    num.SPD = spdGross;
    num.TotalRecdAmt = spdGross + num.ChqAmt;
    usage.sachin = num.SPD - (usage.comm + usage.broker + usage.builder + usage.refund + usage.ft + usage.other);
    return { key: ids.join("+"), ids, found: bks.map((b) => t(b.BkgID)), text, num, usage, otherHeads };
  });
  return { cols: out, missing: all.filter((id) => !byId.has(id)) };
}

// ---------- saved annexures
export interface KhatuListItem { id: number; caseNo: string; title: string; columns: string; status: string; summary: Record<string, number>; updatedAt: string; updatedBy: string }

export async function listKhatu(): Promise<KhatuListItem[]> {
  const db = await getDb();
  const [rows, users] = await Promise.all([
    db.select().from(s.khatuAnnexures).orderBy(sql`${s.khatuAnnexures.updatedAt} desc`),
    db.select({ id: s.users.id, name: s.users.name }).from(s.users),
  ]);
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({ id: r.id, caseNo: r.caseNo, title: r.title, columns: r.columns, status: r.status, summary: r.summary, updatedAt: r.updatedAt.toISOString(), updatedBy: nameOf.get(r.updatedBy ?? -1) ?? "" }));
}

export async function getKhatu(id: number) {
  const db = await getDb();
  const [r] = await db.select().from(s.khatuAnnexures).where(sql`${s.khatuAnnexures.id} = ${id}`);
  if (!r) return null;
  const [u] = r.updatedBy ? await db.select({ name: s.users.name }).from(s.users).where(sql`${s.users.id} = ${r.updatedBy}`) : [];
  return { ...r, updatedByName: u?.name ?? "" };
}

/** Saves an annexure. Booking figures are read again from live data here, never taken from the browser. */
export async function saveKhatu(
  user: { id: number; role: string },
  input: { id?: number | null; title: string; cols: string[][]; status: "Draft" | "Final"; state: Record<string, unknown>; summary: Record<string, number> },
): Promise<{ id: number; caseNo: string }> {
  if (!input.cols.length) throw new Error("Type at least one BkgID.");
  const snapshot = await khatuData(input.cols);
  if (snapshot.missing.length) throw new Error(`Not found in Bkg: ${snapshot.missing.join(", ")}`);
  const db = await getDb();
  const now = new Date();
  const common = { title: input.title.trim(), columns: columnsText(input.cols), status: input.status, state: input.state, snapshot: snapshot as unknown as Record<string, unknown>, summary: input.summary, updatedBy: user.id, updatedAt: now };
  if (input.id) {
    const cur = await getKhatu(input.id);
    if (!cur) throw new Error("This annexure no longer exists.");
    if (cur.status === "Final" && user.role !== "master") throw new Error("This annexure is Final - only Master can change it.");
    await db.update(s.khatuAnnexures).set(common).where(sql`${s.khatuAnnexures.id} = ${input.id}`);
    return { id: cur.id, caseNo: cur.caseNo };
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await db.execute(sql`select coalesce(max(substring(case_no from '[0-9]+$')::int), 0) as mx from khatu_annexures`);
    const [{ mx }] = ("rows" in res ? res.rows : res) as { mx: number }[];
    const caseNo = `Anx-${String(Number(mx) + 1).padStart(4, "0")}`;
    try {
      const [r] = await db.insert(s.khatuAnnexures).values({ ...common, caseNo, createdBy: user.id, createdAt: now }).returning({ id: s.khatuAnnexures.id });
      return { id: r.id, caseNo };
    } catch (e) {
      if (attempt === 2) throw e;
    }
  }
  throw new Error("Could not number the annexure.");
}

export async function deleteKhatu(id: number) {
  const db = await getDb();
  await db.delete(s.khatuAnnexures).where(sql`${s.khatuAnnexures.id} = ${id}`);
}
