import "server-only";
import { SHARED_PERSON_FIELDS } from "./empFields";
import { and, asc, eq, inArray, max, or, sql } from "drizzle-orm";
import { getDb, schema as s, type DB } from "./db";
import { appUrl, sendMail } from "./mail";
import { activeModes, currentPeriods, expHeadList, todayIso, usersByRole } from "./data";
import { str } from "./calc/excel";
import { parseDate } from "./validate";
import { parsePasteMonth } from "./pasteLines";
import type { User } from "./auth";
import { COMPANY } from "./company";
import { resyncEmployees } from "./empSync";
import { planRestore, type MergeLog } from "./restoreDocNo";
import { homeOf, lineDocNo, ofDocument, splitDocNo, validDocBase } from "./docNo";
import { applyBkgUpload, type BkgUploadData } from "./bkgUpload";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Errors = Record<string, string>;
export type ChangeResult = { ok: true; id?: number; applied?: boolean; ref?: string } | { ok: false; errors: Errors; message?: string };

export const NUDGE_HOURS = 4;
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const codeOf = (x: string | null | undefined) => str(x).split("~")[1] ?? "";
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const toNum = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(String(v).replace(/[,\s]/g, "")));
const txt = (v: unknown) => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim());

export const ENTITY_LABEL: Record<string, string> = { exp: "Exp", emp: "Emp", bkg: "Bkg" };
export const ACTION_LABEL: Record<string, string> = {
  create: "New entry", update: "Edit", delete: "Delete", create_doc: "New document", update_doc: "Edit document", delete_doc: "Delete document", bulk_upload: "Upload (add / update)", merge_docs: "Merge entries into one document", split_line: "Split a line into its own document", restore_docno: "Restore old Doc Nos", change: "Effective change", correct: "Correct details", exit: "Exit", rejoin: "Rejoin",
};

// =================================================================== Exp

export const EXP_FIELDS = ["payDate", "valueDate", "head", "mode", "rp", "gross", "gst", "tds", "branch", "bkgId", "emp", "project", "narration", "remarks", "purpose", "paymentMode", "instrNo", "instrDate", "chqBank", "relatedEmpName", "expMonth", "billNo"] as const;
/** relatedEmpName is optional: forms do not carry it, so a form edit leaves the stored value alone. */
export type ExpData = Record<Exclude<(typeof EXP_FIELDS)[number], "relatedEmpName" | "expMonth" | "billNo">, string | number | null> & { relatedEmpName?: string | null; expMonth?: string | null; billNo?: string | null };

/** Everything normalizeExp looks up, loaded ONCE for a whole file (a file of 400 rows otherwise needs thousands of queries and times out). */
export interface ExpCtx {
  heads: Set<string>; modes: Set<string>; emps: Set<string>;
  /** File upload: a BLANK Head, Emp, Mode, date, amount or cheque detail is saved as it is and shown in the Data exception remarks (not rejected). */
  lenient: boolean;
  // the three below are keyed by the BkgID in capitals: a BkgID is matched whatever its letter case (TRPL270i = TRPL270I)
  bkgId: Map<string, string>; // -> the BkgID as the booking spells it (only bookings that exist)
  bkgEmp: Map<string, string | null>; // -> Emp of the booking
  bkgProject: Map<string, string | null>; // -> Project of the booking
  instr: Map<string, { id: number; docNo: string | null; instrDate: string | null; gross: number | null; rp: string | null }[]>; // lower(Chq/UTR no) -> stored entries
}
const low = (v: unknown) => str(v as never).toLowerCase();

/** Loads the lookups for the given raw lines (and the stored entries they correct, whose values are validated again too). */
export async function buildExpCtx(lines: Record<string, unknown>[]): Promise<ExpCtx> {
  const db = await getDb();
  const bkgIds = [...new Set(lines.map((l) => txt(l.bkgId)?.toUpperCase()).filter((x): x is string => !!x))];
  const emps = [...new Set(lines.map((l) => txt(l.emp)).filter((x): x is string => !!x))];
  const instrNos = [...new Set(lines.map((l) => txt(l.instrNo)?.toLowerCase()).filter((x): x is string => !!x))];
  const chunk = <T,>(a: T[], n = 500) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
  const [heads, modes] = await Promise.all([expHeadList(), activeModes()]);
  const ctx: ExpCtx = { heads: new Set(heads.map((h) => h.head.toLowerCase())), modes: new Set(modes.map((m) => m.toLowerCase())), emps: new Set(), bkgId: new Map(), bkgEmp: new Map(), bkgProject: new Map(), instr: new Map(), lenient: true };
  for (const c of chunk(bkgIds)) {
    const r = await db.select({ id: s.bookings.bkgId, data: s.bookings.data }).from(s.bookings).where(inArray(sql`upper(${s.bookings.bkgId})`, c));
    for (const b of r) {
      const k = b.id.toUpperCase();
      ctx.bkgId.set(k, b.id);
      ctx.bkgEmp.set(k, ((b.data as Record<string, unknown>).Emp as string) ?? null);
      ctx.bkgProject.set(k, txt((b.data as Record<string, unknown>).Project));
    }
  }
  // Emp of a booking is looked up too (it is the default Emp)
  const allEmps = [...new Set([...emps, ...[...ctx.bkgEmp.values()].filter((x): x is string => !!x)])];
  for (const c of chunk(allEmps)) {
    const r = await db.selectDistinct({ emp: s.employees.emp }).from(s.employees).where(inArray(s.employees.emp, c));
    for (const e of r) ctx.emps.add(e.emp);
  }
  for (const c of chunk(instrNos)) {
    const r = await db.select({ id: s.expEntries.id, docNo: s.expEntries.docNo, instrNo: s.expEntries.instrNo, instrDate: s.expEntries.instrDate, gross: s.expEntries.gross, rp: s.expEntries.rp })
      .from(s.expEntries).where(inArray(sql`lower(${s.expEntries.instrNo})`, c));
    for (const e of r) { const k = low(e.instrNo); ctx.instr.set(k, [...(ctx.instr.get(k) ?? []), { id: e.id, docNo: e.docNo, instrDate: e.instrDate as string | null, gross: e.gross as number | null, rp: e.rp }]); }
  }
  return ctx;
}

export async function normalizeExp(raw: Record<string, unknown>, selfId?: number | null, ctx?: ExpCtx): Promise<{ data: ExpData; errors: Errors }> {
  const db = await getDb();
  const d: ExpData = {
    payDate: parseDate(raw.payDate ?? "") ?? null,
    valueDate: parseDate(raw.valueDate ?? raw.payDate ?? "") ?? null,
    head: txt(raw.head),
    mode: txt(raw.mode),
    rp: txt(raw.rp),
    gross: toNum(raw.gross),
    gst: toNum(raw.gst),
    tds: toNum(raw.tds),
    branch: txt(raw.branch),
    bkgId: txt(raw.bkgId)?.toUpperCase() ?? null, // replaced by the booking's own spelling once found
    emp: txt(raw.emp),
    project: txt(raw.project),
    narration: txt(raw.narration),
    remarks: txt(raw.remarks),
    purpose: txt(raw.purpose),
    paymentMode: txt(raw.paymentMode),
    instrNo: txt(raw.instrNo),
    instrDate: txt(raw.instrDate) ? parseDate(raw.instrDate) ?? null : null,
    chqBank: txt(raw.chqBank),
    ...(raw.relatedEmpName !== undefined ? { relatedEmpName: txt(raw.relatedEmpName) } : {}),
    ...(raw.expMonth !== undefined ? { expMonth: txt(raw.expMonth) } : {}),
    ...(raw.billNo !== undefined ? { billNo: txt(raw.billNo) } : {}),
  };
  const e: Errors = {};
  if (d.expMonth) {
    const mth = parsePasteMonth(d.expMonth);
    if (!mth) e.expMonth = "ExpMonth must be a month such as 2026-10";
    else d.expMonth = isDate(d.payDate) && mth === str(d.payDate).slice(0, 7) ? null : mth; // the same as the PayDate month = the formula, nothing to store
  }
  const soft = !!ctx?.lenient; // a blank value is allowed (and flagged by Data exceptions); a value that is typed but unknown or malformed is still an error
  if (!isDate(d.payDate) && !(soft && !txt(d.payDate))) e.payDate = "Pay date is required (dd-mm-yyyy)";
  if (!isDate(d.valueDate) && !(soft && !txt(d.valueDate))) e.valueDate = "Value date is required";
  const heads = ctx ? null : await expHeadList();
  if (!d.head) { if (!soft) e.head = "Head is required"; }
  else if (!(ctx ? ctx.heads.has(low(d.head)) : heads!.some((h) => h.head.toLowerCase() === str(d.head).toLowerCase()))) e.head = "Unknown head";
  const modes = ctx ? null : await activeModes();
  if (!d.mode) { if (!soft) e.mode = "Mode is required"; }
  else if (!(ctx ? ctx.modes.has(low(d.mode)) : modes!.some((m) => m.toLowerCase() === str(d.mode).toLowerCase()))) e.mode = "Not in the Mode master";
  // Cheque / UTR details belong to Mode = Chq only
  if (str(d.mode).toLowerCase() === "chq") {
    // (soft: missing cheque details are flagged by Data exceptions)
    if (!soft && !d.purpose) e.purpose = "Purpose is required for a Chq entry";
    if (!soft && !d.paymentMode) e.paymentMode = "PaymentMode is required (Cheque, RTGS, UPI...)";
    if (!soft && !d.instrNo) e.instrNo = "Chq / UTR No is required";
    if (!soft && !isDate(d.instrDate)) e.instrDate = "Chq / UTR Date is required";
  } else {
    d.purpose = d.paymentMode = d.instrNo = d.instrDate = d.chqBank = null;
  }
  // the same Chq/UTR No, date and amount may legitimately appear on several entries (one payment can cover 2 bookings): no duplicate check
  if (d.rp !== "Receipt" && d.rp !== "Payment") e.rp = "Choose Receipt or Payment";
  for (const k of ["gross", "gst", "tds"] as const) {
    const v = d[k];
    if (v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) e[k] = "Must be a positive number";
  }
  if (d.gross === null && !soft) e.gross = "Gross is required";
  if (d.bkgId) {
    let found = false;
    let bEmp: string | null = null;
    let bProject: string | null = null;
    const k = str(d.bkgId); // in capitals
    if (ctx) { found = ctx.bkgId.has(k); bEmp = ctx.bkgEmp.get(k) ?? null; bProject = ctx.bkgProject.get(k) ?? null; d.bkgId = ctx.bkgId.get(k) ?? k; }
    else {
      const [b] = await db.select({ id: s.bookings.bkgId, data: s.bookings.data }).from(s.bookings).where(sql`upper(${s.bookings.bkgId}) = ${k}`);
      found = !!b; if (b) d.bkgId = b.id; bEmp = b ? ((b.data.Emp as string) ?? null) : null; bProject = b ? txt(b.data.Project) : null;
    }
    if (!found) e.bkgId = "No booking with this BkgID";
    else {
      if (!d.emp) d.emp = bEmp; // blank Emp = the booking's Emp (a typed Emp is kept)
      if (!d.project) d.project = bProject; // blank Project = the booking's Project
    }
  }
  if (!d.emp) { if (!soft) e.emp = "Choose the employee"; }
  else if (ctx) {
    if (!ctx.emps.has(str(d.emp))) e.emp = "Not found in Emp";
  } else {
    const [x] = await db.select({ id: s.employees.id }).from(s.employees).where(eq(s.employees.emp, str(d.emp))).limit(1);
    if (!x) e.emp = "Not found in Emp";
  }
  return { data: d, errors: e };
}

/** Chq entries are numbered Chq-00001...; everything else RP00001... */
async function nextDocNo(tx: Tx, mode: string | null): Promise<string> {
  await tx.execute(sql`select pg_advisory_xact_lock(424243)`);
  const prefix = str(mode).toLowerCase() === "chq" ? "Chq-" : "RP";
  return `${prefix}${String((await lastNumber(tx, prefix)) + 1).padStart(5, "0")}`;
}

async function applyExp(tx: Tx, action: string, targetId: number | null, d: ExpData, userId: number, before: Record<string, unknown> | null = null): Promise<string> {
  if (action === "bulk_upload") return applyBulkUpload(tx, d as never, before, userId);
  if (action === "merge_docs") return applyMerge(tx, d as never);
  if (action === "split_line") return applySplit(tx, d as never);
  if (action === "rename_docno") return applyRename(tx, d as never);
  if (action === "restore_docno") return applyRestore(tx, d as never);
  if (action.endsWith("_doc")) return applyExpDoc(tx, action, d as unknown as ExpDocData, userId);
  if (action === "create") {
    const docNo = await nextDocNo(tx, d.mode as string | null);
    await tx.insert(s.expEntries).values({ ...(d as Record<string, unknown>), docNo, docBase: docNo, lineNo: null, createdBy: userId } as never);
    return docNo;
  }
  const [cur] = await tx.select().from(s.expEntries).where(eq(s.expEntries.id, targetId!));
  if (!cur) throw new Error("Exp entry no longer exists");
  if (action === "update") await tx.update(s.expEntries).set({ ...(d as Record<string, unknown>), updatedAt: new Date() } as never).where(eq(s.expEntries.id, targetId!));
  if (action === "delete") await tx.delete(s.expEntries).where(eq(s.expEntries.id, targetId!));
  return cur.docNo ?? String(targetId);
}

export async function requestExp(user: User, action: "create" | "update" | "delete", raw: Record<string, unknown>, targetId?: number): Promise<ChangeResult> {
  if (user.role !== "admin" && user.role !== "master") return { ok: false, errors: {}, message: "Only Admin or Master can change Exp." };
  const db = await getDb();
  let before: Record<string, unknown> | null = null;
  if (action !== "create") {
    const [cur] = await db.select().from(s.expEntries).where(eq(s.expEntries.id, targetId ?? -1));
    if (!cur) return { ok: false, errors: {}, message: "Entry not found" };
    before = cur as never;
  }
  let data: ExpData;
  if (action === "delete") data = before as never;
  else {
    const n = await normalizeExp(raw, targetId ?? null);
    if (Object.keys(n.errors).length) return { ok: false, errors: n.errors };
    data = n.data;
  }
  return submit(user, "exp", action, targetId ?? null, data as never, before);
}

// =================================================================== Emp

export const EMP_PERIOD_FIELDS = ["reportingHead", "branch", "revShare", "expShare", "type", "designation", "department", "status", "applicable", "company", "remarks", "seatChargeStart"] as const;
export const EMP_PERSON_FIELDS = ["gender", "doj", "email", "mobile", "dob", "salary", "minSalary", "fatherName", "motherName", "permanentAddress", "currentAddress", "pan", "aadhaar", "bankName", "bankAccount", "ifsc"] as const;
const DATE_FIELDS = new Set(["doj", "dob", "seatChargeStart"]);
const NUM_FIELDS = new Set(["revShare", "expShare"]);

/** A share typed as 0.9 or 90% (a bare number above 1 is kept so it is rejected, never guessed). Unreadable text stays as text so the check flags it. */
function shareNum(v: unknown): number | string | null {
  if (v === "" || v === null || v === undefined) return null;
  const t = String(v).replace(/[,s]/g, "");
  const pct = t.endsWith("%");
  const n = Number(pct ? t.slice(0, -1) : t);
  if (!Number.isFinite(n)) return String(v);
  return pct ? n / 100 : n;
}

function cleanEmpFields(raw: Record<string, unknown>, keys: readonly string[]) {
  const out: Record<string, string | number | null> = {};
  for (const k of keys) {
    if (!(k in raw)) continue;
    const v = raw[k];
    if (DATE_FIELDS.has(k)) out[k] = txt(v) ? parseDate(v) : null;
    else if (NUM_FIELDS.has(k)) out[k] = shareNum(v);
    else out[k] = txt(v);
  }
  return out;
}

async function empRows() {
  const db = await getDb();
  return db.select().from(s.employees).orderBy(asc(s.employees.seq));
}

export type EmpAction = "create" | "change" | "correct" | "exit" | "rejoin";
type EmpDbRow = typeof s.employees.$inferSelect;
export interface EmpCtx { rows: EmpDbRow[]; current: EmpDbRow[]; names: Set<string> }

export async function empCtx(): Promise<EmpCtx> {
  const rows = await empRows();
  return { rows, current: currentPeriods(rows), names: new Set(rows.map((r) => r.emp)) };
}

export async function requestEmp(user: User, action: EmpAction, raw: Record<string, unknown>): Promise<ChangeResult> {
  if (user.role !== "hr" && user.role !== "master") return { ok: false, errors: {}, message: "Only HR or Master can change Emp." };
  const b = buildEmp(action, raw, await empCtx());
  if (b.notFound) return { ok: false, errors: { code: "Employee not found" } };
  if (Object.keys(b.errors).length) return { ok: false, errors: b.errors };
  return submit(user, "emp", action, (b.data.periodId as number) ?? null, b.data, b.before);
}

/** Checks one Emp change (form or upload row) and builds what will be applied. Shared so both follow the same rules. */
export function buildEmp(action: EmpAction, raw: Record<string, unknown>, ctx: EmpCtx): { data: Record<string, unknown>; before: Record<string, unknown> | null; errors: Errors; notFound?: boolean } {
  const { rows, current, names } = ctx;
  const e: Errors = {};
  let data: Record<string, unknown> = {};
  let before: Record<string, unknown> | null = null;

  const checkRH = (rh: unknown, self?: string) => {
    if (!txt(rh)) return "Reporting head is required";
    if (!names.has(str(rh as string)) && str(rh as string) !== self) return "Reporting head not found in Emp (use Name~Code)";
    return null;
  };
  const checkShare = (k: string, v: unknown) => {
    if (v !== null && v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1)) e[k] = "Enter a fraction between 0 and 1 (e.g. 1 = 100%)";
  };

  if (action === "create") {
    const name = txt(raw.name), code = txt(raw.code);
    if (!name) e.name = "Name is required";
    if (!code) e.code = "Employee code is required";
    else if (/[~|]/.test(code)) e.code = "Code cannot contain ~ or |";
    else if (rows.some((r) => codeOf(r.emp).toLowerCase() === code.toLowerCase())) e.code = "This code already exists";
    const f = cleanEmpFields(raw, [...EMP_PERIOD_FIELDS, ...EMP_PERSON_FIELDS]);
    const emp = `${name}~${code}`;
    const rhErr = checkRH(f.reportingHead, emp);
    if (rhErr) e.reportingHead = rhErr;
    if (!isDate(f.doj)) e.doj = "Date of joining is required";
    checkShare("revShare", f.revShare);
    checkShare("expShare", f.expShare);
    data = { ...f, emp, status: f.status ?? "Active", company: f.company ?? COMPANY.empCompany, applicable: f.applicable ?? "Y" };
  }

  if (action === "change" || action === "correct" || action === "exit" || action === "rejoin") {
    const code = txt(raw.code);
    const cur = current.find((r) => codeOf(r.emp).toLowerCase() === str(code).toLowerCase());
    if (!cur) return { data: {}, before: null, errors: { code: "Employee not found" }, notFound: true };
    before = cur as never;
    if (action === "change") {
      const eff = parseDate(raw.effectiveFrom ?? "");
      if (!isDate(eff)) e.effectiveFrom = "Effective date is required";
      else if (eff! <= cur.changeDateFrom) e.effectiveFrom = `Must be after the current period start (${cur.changeDateFrom})`;
      else if (cur.changeDateTo && eff! > addDays(cur.changeDateTo, 1)) e.effectiveFrom = "This employee has exited — use Rejoin";
      const f = cleanEmpFields(raw, EMP_PERIOD_FIELDS);
      if ("reportingHead" in f) {
        const rhErr = checkRH(f.reportingHead, cur.emp);
        if (rhErr) e.reportingHead = rhErr;
      }
      checkShare("revShare", f.revShare);
      checkShare("expShare", f.expShare);
      const changed = Object.fromEntries(Object.entries(f).filter(([k, v]) => String((cur as never)[k] ?? "") !== String(v ?? "")));
      // Inactive on a Change would hide them from the lists while their period stays open (man-months and seat cost keep counting): leaving is an Exit
      if (String(changed.status ?? "").trim().toLowerCase() === "inactive") e.status = "Inactive ends the employment - use Exit (and Rejoin if they come back), not Change";
      if (!Object.keys(changed).length && !e.effectiveFrom) e.form = "Nothing was changed";
      data = { code: codeOf(cur.emp), emp: cur.emp, periodId: cur.id, effectiveFrom: eff, changes: changed };
    }
    if (action === "correct") {
      // any period of this employee can be corrected (default: the current one); an earlier period takes only its own fields (not the personal details shared by every row)
      const target = raw.periodId ? rows.find((r) => r.id === Number(raw.periodId) && codeOf(r.emp).toLowerCase() === str(code).toLowerCase()) : cur;
      if (!target) return { data: {}, before: null, errors: { code: "Period not found" }, notFound: true };
      const older = target.id !== cur.id;
      before = target as never;
      const f = cleanEmpFields(raw, [...(older ? EMP_PERSON_FIELDS.filter((k) => !(SHARED_PERSON_FIELDS as readonly string[]).includes(k)) : EMP_PERSON_FIELDS), "remarks", "designation", "department", "applicable", "seatChargeStart", "revShare", "expShare"]);
      checkShare("revShare", f.revShare);
      checkShare("expShare", f.expShare);
      const changed: Record<string, unknown> = Object.fromEntries(Object.entries(f).filter(([k, v]) => String((target as never)[k] ?? "") !== String(v ?? "")));
      // the exit date of an employee who has left: the end of their last period
      if (!cur.changeDateTo && txt(raw.exitDate)) e.exitDate = "This employee has not left - use Exit";
      if (older && txt(raw.exitDate)) e.exitDate = "Only the last history row has an exit date";
      if (!older && cur.changeDateTo && raw.exitDate !== undefined) {
        const xd = parseDate(raw.exitDate ?? "");
        if (!isDate(xd)) e.exitDate = "Exit date is required (use Rejoin for someone who came back)";
        else if (xd! < cur.changeDateFrom) e.exitDate = `Cannot be before the period start (${cur.changeDateFrom})`;
        else if (xd !== cur.changeDateTo) changed.exitDate = xd;
      }
      // DOJ is the start of the employee's first history row: a corrected DOJ moves that start (and is the DOJ of every row of that stint)
      let dojMove: { firstId: number; ids: number[] } | undefined;
      if (changed.doj !== undefined) {
        const mine = rows.filter((r) => r.emp === cur.emp).sort((a, b) => a.changeDateFrom.localeCompare(b.changeDateFrom));
        let i = mine.findIndex((r) => r.id === target.id);
        // walk back over rows that follow on without a gap (a re-join after an exit starts a new stint)
        while (i > 0 && mine[i - 1].changeDateTo && addDays(mine[i - 1].changeDateTo!, 1) === mine[i].changeDateFrom) i--;
        const first = mine[i];
        const stint = [first];
        for (let j = i + 1; j < mine.length && stint[stint.length - 1].changeDateTo && addDays(stint[stint.length - 1].changeDateTo!, 1) === mine[j].changeDateFrom; j++) stint.push(mine[j]);
        const doj = changed.doj as string | null;
        if (!isDate(doj)) e.doj = "Date of joining is required";
        else if (first.changeDateTo && doj! > first.changeDateTo) e.doj = `Cannot be after the end of the first history row (${first.changeDateTo}) - correct that row first`;
        else if (i > 0 && mine[i - 1].changeDateTo && doj! <= mine[i - 1].changeDateTo!) e.doj = `Must be after the earlier exit (${mine[i - 1].changeDateTo})`;
        else dojMove = { firstId: first.id, ids: stint.map((r) => r.id) };
      }
      if (!Object.keys(changed).length && !e.exitDate) e.form = "Nothing was changed";
      data = { code: codeOf(cur.emp), emp: cur.emp, periodId: target.id, changes: changed, ...(dojMove ? { dojMove } : {}) };
    }
    if (action === "exit") {
      const exitDate = parseDate(raw.exitDate ?? "");
      if (!isDate(exitDate)) e.exitDate = "Exit date is required";
      else if (exitDate! < cur.changeDateFrom) e.exitDate = `Cannot be before the current period start (${cur.changeDateFrom})`;
      if (cur.changeDateTo) e.exitDate = "This employee has already exited";
      const reassign = Array.isArray(raw.reassign) ? (raw.reassign as { emp: string; newHead: string }[]) : [];
      const reportees = current.filter((r) => r.changeDateTo === null && r.reportingHead === cur.emp && r.emp !== cur.emp);
      const plan = reportees.map((r) => {
        const pick = reassign.find((x) => x.emp === r.emp)?.newHead || cur.reportingHead;
        if (pick === cur.emp) e[`reassign:${r.emp}`] = "Pick someone other than the person leaving";
        else if (!names.has(pick)) e[`reassign:${r.emp}`] = "Not found in Emp";
        return { emp: r.emp, periodId: r.id, newHead: pick };
      });
      data = { code: codeOf(cur.emp), emp: cur.emp, periodId: cur.id, exitDate, reassign: plan };
    }
    if (action === "rejoin") {
      // someone who left and came back under the same code: a new history row (a new stint) starts on the rejoining date, leaving a gap.
      // Effective From (or DOJ) = rejoining date. Exit Date = last day of the earlier stint: closes it if the site still shows them working
      // (their reportees move as on Exit), or corrects the stored exit date when it differs.
      const eff = txt(raw.effectiveFrom) ? parseDate(raw.effectiveFrom) : null;
      const dj = txt(raw.doj) ? parseDate(raw.doj) : null;
      const rejoin = isDate(eff) ? eff : isDate(dj) ? dj : null;
      if (!rejoin) e.effectiveFrom = "Rejoining date is required (Effective From)";
      else if (isDate(eff) && isDate(dj) && eff !== dj) e.doj = `DOJ (${dj}) and Effective From (${eff}) differ - both mean the rejoining date`;
      const xd = txt(raw.exitDate) ? parseDate(raw.exitDate) : null;
      let lastDay: string | null = cur.changeDateTo;
      let closeOn: string | null = null;
      let correctExit: string | null = null;
      let plan: { emp: string; periodId: number; newHead: string }[] = [];
      if (txt(raw.exitDate) && !isDate(xd)) e.exitDate = "Exit Date cannot be read";
      else if (cur.changeDateTo) {
        // already left: a different Exit Date corrects the stored one (as Correct would), in the same row
        if (xd && xd !== cur.changeDateTo) {
          if (xd < cur.changeDateFrom) e.exitDate = `Cannot be before the start of their last history row (${cur.changeDateFrom})`;
          else lastDay = correctExit = xd;
        }
      } else if (!xd) e.exitDate = "Still working on the site - give the last working day of the earlier stint (Exit Date)";
      else if (xd < cur.changeDateFrom) e.exitDate = `Cannot be before the current period start (${cur.changeDateFrom})`;
      else {
        // still working: closed on Exit Date; people reporting to them move from the next day, as on Exit
        lastDay = closeOn = xd;
        const reassign = Array.isArray(raw.reassign) ? (raw.reassign as { emp: string; newHead: string }[]) : [];
        plan = current.filter((r) => r.changeDateTo === null && r.reportingHead === cur.emp && r.emp !== cur.emp).map((r) => {
          const pick = reassign.find((x) => x.emp === r.emp)?.newHead || cur.reportingHead;
          if (pick === cur.emp) e[`reassign:${r.emp}`] = "Pick someone other than the person leaving";
          else if (!names.has(pick)) e[`reassign:${r.emp}`] = "Not found in Emp";
          return { emp: r.emp, periodId: r.id, newHead: pick };
        });
      }
      if (rejoin && lastDay && rejoin <= addDays(lastDay, 1)) e.effectiveFrom = `Must be after ${addDays(lastDay, 1)} (the day after the exit on ${lastDay}); with no break use Change`;
      const f = cleanEmpFields(raw, [...EMP_PERIOD_FIELDS, ...EMP_PERSON_FIELDS].filter((k) => k !== "doj"));
      if ("reportingHead" in f) {
        const rhErr = checkRH(f.reportingHead, cur.emp);
        if (rhErr) e.reportingHead = rhErr;
      }
      if (f.status && String(f.status).toLowerCase() !== "active") e.status = "A rejoining employee is Active";
      delete f.status;
      checkShare("revShare", f.revShare);
      checkShare("expShare", f.expShare);
      const changed = Object.fromEntries(Object.entries(f).filter(([k, v]) => String((cur as never)[k] ?? "") !== String(v ?? "")));
      data = { code: codeOf(cur.emp), emp: cur.emp, periodId: cur.id, rejoinDate: rejoin, ...(closeOn ? { exitDate: closeOn, reassign: plan } : {}), ...(correctExit ? { correctExit, oldExit: cur.changeDateTo } : {}), changes: changed };
    }
  }
  return { data, before, errors: e };
}

/** Emp upload: one all-or-nothing change. HR waits for Master approval; Master applies at once. */
export interface EmpUploadItem { row: number; action: EmpAction; data: Record<string, unknown> }
export async function requestEmpUpload(user: User, fileName: string, items: EmpUploadItem[]): Promise<ChangeResult> {
  if (user.role !== "master") return { ok: false, errors: {}, message: "You are not allowed to upload Emp." };
  if (!items.length) return { ok: false, errors: {}, message: "Nothing to add or change in this file." };
  try {
    return await submit(user, "emp", "bulk_upload", null, { fileName, items } as never, null);
  } catch (e) {
    return { ok: false, errors: {}, message: (e as Error).message };
  }
}

export function empUploadCounts(items: EmpUploadItem[] = []) {
  const n = (a: string) => items.filter((i) => i.action === a).length;
  return `${n("create")} new employee(s), ${n("change")} history change(s), ${n("correct")} correction(s), ${n("exit")} exit(s)${n("rejoin") ? `, ${n("rejoin")} rejoin(s)` : ""}`;
}

/** Applies upload rows in a safe order: new employees, then changes and corrections, then exits, then rejoins. */
async function applyEmpUpload(tx: Tx, d: { items: EmpUploadItem[] }): Promise<string> {
  const order: Record<string, number> = { create: 0, change: 1, correct: 1, exit: 2, rejoin: 3 };
  const items = [...d.items].sort((a, b) => order[a.action] - order[b.action] || a.row - b.row);
  for (const it of items) {
    if (it.action === "exit" || (it.action === "rejoin" && it.data.exitDate)) {
      // a reportee may have got a new period earlier in this file: move whoever still reports to the leaver, using their open period now
      const plan: { emp: string; periodId: number; newHead: string }[] = [];
      for (const r of (it.data.reassign as { emp: string; newHead: string }[]) ?? []) {
        const [open] = await tx.select().from(s.employees).where(and(eq(s.employees.emp, r.emp), sql`${s.employees.changeDateTo} is null`));
        if (open && open.reportingHead === it.data.emp) plan.push({ emp: r.emp, periodId: open.id, newHead: r.newHead });
      }
      await applyEmpAction(tx, it.action, { ...it.data, reassign: plan });
    } else await applyEmpAction(tx, it.action, it.data);
  }
  return `${d.items.length} row(s)`;
}

async function nextSeq(tx: Tx) {
  const [r] = await tx.select({ m: max(s.employees.seq) }).from(s.employees);
  return (r?.m ?? 0) + 1;
}

/** Close a period on `to` and open a copy from `to + 1` with `changes` applied. */
async function splitPeriod(tx: Tx, periodId: number, to: string, changes: Record<string, unknown>) {
  const [cur] = await tx.select().from(s.employees).where(eq(s.employees.id, periodId));
  if (!cur) throw new Error("Employee period no longer exists");
  if (cur.changeDateTo !== null) throw new Error(`${cur.emp} is no longer in an open period`);
  // the open period already starts after `to` (e.g. a change from the 1st, then their manager exits on the 30th):
  // apply the new values to that period itself instead of closing it before it starts
  if (addDays(to, 1) <= cur.changeDateFrom) {
    await tx.update(s.employees).set(changes as never).where(eq(s.employees.id, periodId));
    return;
  }
  await tx.update(s.employees).set({ changeDateTo: to, exitDate: to }).where(eq(s.employees.id, periodId));
  const { id: _id, seq: _seq, ...copy } = cur;
  await tx.insert(s.employees).values({ ...copy, ...(changes as Record<string, unknown>), seq: await nextSeq(tx), changeDateFrom: addDays(to, 1), changeDateTo: null, exitDate: null } as never);
}

/** Makes every older row of an employee carry the personal details of the latest row (blank values never overwrite). */
async function syncSharedPerson(tx: Tx) {
  const rows = await tx.select().from(s.employees);
  const latest = new Map<string, EmpDbRow>();
  for (const r of rows) { const l = latest.get(r.emp); if (!l || r.changeDateFrom > l.changeDateFrom || (r.changeDateFrom === l.changeDateFrom && r.seq > l.seq)) latest.set(r.emp, r); }
  for (const r of rows) {
    const l = latest.get(r.emp)!;
    if (l.id === r.id) continue;
    const diff: Record<string, unknown> = {};
    for (const k of SHARED_PERSON_FIELDS) { const v = (l as never)[k]; if (v !== null && v !== undefined && v !== "" && String((r as never)[k] ?? "") !== String(v)) diff[k] = v; }
    if (Object.keys(diff).length) await tx.update(s.employees).set(diff as never).where(eq(s.employees.id, r.id));
  }
}

/** Applies an Emp change, then recomputes the derived columns (Director, chain, seat cost...) of every row. */
async function applyEmp(tx: Tx, action: string, d: Record<string, unknown>): Promise<string> {
  const ref = await applyEmpAction(tx, action, d);
  await syncSharedPerson(tx);
  await resyncEmployees(tx);
  return ref;
}

async function applyEmpAction(tx: Tx, action: string, d: Record<string, unknown>): Promise<string> {
  if (action === "bulk_upload") return applyEmpUpload(tx, d as unknown as { items: EmpUploadItem[] });
  if (action === "create") {
    const { emp, ...f } = d as Record<string, never>;
    await tx.insert(s.employees).values({ ...(f as object), emp, seq: await nextSeq(tx), changeDateFrom: (d.doj as string), changeDateTo: null } as never);
    return String(emp);
  }
  if (action === "change") {
    await splitPeriod(tx, d.periodId as number, addDays(d.effectiveFrom as string, -1), d.changes as Record<string, unknown>);
    return String(d.emp);
  }
  if (action === "correct") {
    // the chosen period row only (the current one unless another was picked); other history rows keep their values
    const ch = { ...(d.changes as Record<string, unknown>) };
    if (ch.exitDate) ch.changeDateTo = ch.exitDate; // a corrected exit date moves the end of the last period
    await tx.update(s.employees).set(ch as never).where(eq(s.employees.id, d.periodId as number));
    // DOB, father's name, PAN, bank... are the same on every row of the employee: copy them to all periods
    const shared = Object.fromEntries(Object.entries(d.changes as Record<string, unknown>).filter(([k]) => (SHARED_PERSON_FIELDS as readonly string[]).includes(k)));
    if (Object.keys(shared).length) await tx.update(s.employees).set(shared as never).where(eq(s.employees.emp, d.emp as string));
    // a corrected DOJ: every row of that stint carries it, and the first row starts on it
    const mv = d.dojMove as { firstId: number; ids: number[] } | undefined;
    const doj = (d.changes as Record<string, unknown>).doj as string | undefined;
    if (mv && doj) {
      await tx.update(s.employees).set({ doj }).where(inArray(s.employees.id, mv.ids));
      await tx.update(s.employees).set({ changeDateFrom: doj }).where(eq(s.employees.id, mv.firstId));
    }
    return String(d.emp);
  }
  if (action === "exit") {
    const exitDate = d.exitDate as string;
    const [cur] = await tx.select().from(s.employees).where(eq(s.employees.id, d.periodId as number));
    if (!cur || cur.changeDateTo !== null) throw new Error("This employee has already exited");
    await tx.update(s.employees).set({ changeDateTo: exitDate, exitDate, status: "Inactive" }).where(eq(s.employees.id, cur.id));
    for (const r of d.reassign as { periodId: number; newHead: string }[]) await splitPeriod(tx, r.periodId, exitDate, { reportingHead: r.newHead });
    return String(d.emp);
  }
  if (action === "rejoin") {
    const [cur] = await tx.select().from(s.employees).where(eq(s.employees.id, d.periodId as number));
    if (!cur) throw new Error("Employee period no longer exists");
    const rejoinDate = d.rejoinDate as string;
    if (d.exitDate) {
      if (cur.changeDateTo !== null) throw new Error(`${cur.emp} has already exited`);
      const exitDate = d.exitDate as string;
      await tx.update(s.employees).set({ changeDateTo: exitDate, exitDate, status: "Inactive" }).where(eq(s.employees.id, cur.id));
      for (const r of (d.reassign as { periodId: number; newHead: string }[] | undefined) ?? []) await splitPeriod(tx, r.periodId, exitDate, { reportingHead: r.newHead });
    } else if (cur.changeDateTo === null) throw new Error(`${cur.emp} has not left - give the Exit Date of the earlier stint`);
    else if (d.correctExit) await tx.update(s.employees).set({ changeDateTo: d.correctExit as string, exitDate: d.correctExit as string }).where(eq(s.employees.id, cur.id));
    const { id: _id, seq: _seq, ...copy } = cur;
    // the new stint: DOJ = rejoining date (seat-charge exemption and DaysWorked count from it); the gap is not charged
    await tx.insert(s.employees).values({ ...copy, ...(d.changes as Record<string, unknown>), status: "Active", doj: rejoinDate, seq: await nextSeq(tx), changeDateFrom: rejoinDate, changeDateTo: null, exitDate: null } as never);
    return String(d.emp);
  }
  throw new Error(`Unknown action ${action}`);
}

// =================================================================== Exp documents (one transaction, many lines)

export type ExpDocLine = ExpData & { id?: number };
export interface ExpDocData { docBase: string | null; lines: ExpDocLine[] }
const MAX_DOC_LINES = 300;

/** All lines of a document, in line order. The base also matches rows imported without a doc_base. */
export async function docLines(db: DB | Tx, base: string) {
  return db.select().from(s.expEntries)
    .where(or(eq(s.expEntries.docBase, base), and(sql`${s.expEntries.docBase} is null`, eq(s.expEntries.docNo, base))))
    .orderBy(asc(s.expEntries.lineNo), asc(s.expEntries.id));
}

/** Validates every line (header defaults are already merged in by the form) and, for a new document, the typed number. */
export async function normalizeExpDoc(raw: Record<string, unknown>, existingBase: string | null, ctx?: ExpCtx): Promise<{ data: ExpDocData; errors: Errors }> {
  const db = await getDb();
  const errors: Errors = {};
  const rawLines = Array.isArray(raw.lines) ? (raw.lines as Record<string, unknown>[]) : [];
  if (!rawLines.length) errors.lines = "Add at least one line";
  if (rawLines.length > MAX_DOC_LINES) errors.lines = `A document can have up to ${MAX_DOC_LINES} lines`;

  let docBase: string | null = existingBase;
  if (!existingBase) {
    const typed = txt(raw.docNo);
    if (typed) {
      if (!validDocBase(typed)) errors.docNo = "Use letters, digits and - _ . / only (2 to 40 characters)";
      else {
        const clash = await db.select({ id: s.expEntries.id }).from(s.expEntries)
          .where(or(sql`lower(${s.expEntries.docBase}) = ${typed.toLowerCase()}`, sql`lower(${s.expEntries.docNo}) = ${typed.toLowerCase()}`)).limit(1);
        if (clash.length) errors.docNo = "This document number is already used";
        docBase = typed;
      }
    }
  }

  const lines: ExpDocLine[] = [];
  for (let i = 0; i < Math.min(rawLines.length, MAX_DOC_LINES); i++) {
    const rl = rawLines[i];
    const id = typeof rl.id === "number" ? rl.id : undefined;
    const n = await normalizeExp(rl, id ?? null, ctx);
    for (const [k, v] of Object.entries(n.errors)) errors[`line.${i}.${k}`] = v;
    lines.push({ ...n.data, ...(id !== undefined ? { id } : {}) });
  }
  return { data: { docBase, lines }, errors };
}

/** The highest automatic number in use: a merged entry keeps its DocNo, so DocNos count as well as document numbers. */
async function lastNumber(tx: Tx, prefix: string): Promise<number> {
  const r = await tx.execute(sql`select max((substring(x from ${`^${prefix}([0-9]+)`}))::int) as n from (select doc_base as x from exp_entries union all select doc_no from exp_entries) t where x ~ ${`^${prefix}[0-9]+(-[0-9]+[A-Z]?)?$`}`);
  return (("rows" in r ? r.rows : r) as { n: number | null }[])[0]?.n ?? 0;
}

/** Next document number: Chq-nnnnn for a Chq document, RPnnnnn otherwise. */
async function nextDocBase(tx: Tx, mode: string | null): Promise<string> {
  await tx.execute(sql`select pg_advisory_xact_lock(424243)`);
  const prefix = str(mode).toLowerCase() === "chq" ? "Chq-" : "RP";
  return `${prefix}${String((await lastNumber(tx, prefix)) + 1).padStart(5, "0")}`;
}

const lineValues = (l: ExpDocLine) => Object.fromEntries(EXP_FIELDS.filter((k) => (k !== "relatedEmpName" && k !== "expMonth" && k !== "billNo") || l[k] !== undefined).map((k) => [k, l[k] ?? null]));

/** A one-line document that gets more lines: its own line counts as line 1 and keeps its DocNo, so the added ones are -02, -03. */
async function numberFirstLine(tx: Tx, base: string, cur: { id: number; docNo: string | null; lineNo: number | null }[]) {
  if (cur.length !== 1 || cur[0].lineNo !== null || cur[0].docNo !== base) return;
  await tx.update(s.expEntries).set({ lineNo: 1, updatedAt: new Date() }).where(eq(s.expEntries.id, cur[0].id));
  cur[0].lineNo = 1;
}

async function applyExpDoc(tx: Tx, action: string, d: ExpDocData, userId: number): Promise<string> {
  if (action === "create_doc") {
    const base = d.docBase ?? (await nextDocBase(tx, d.lines[0]?.mode as string | null));
    const clash = await tx.select({ id: s.expEntries.id }).from(s.expEntries).where(or(eq(s.expEntries.docBase, base), eq(s.expEntries.docNo, base))).limit(1);
    if (clash.length) throw new Error(`Document ${base} already exists`);
    const single = d.lines.length === 1;
    await tx.insert(s.expEntries).values(d.lines.map((l, i) => ({
      ...lineValues(l), docBase: base, lineNo: single ? null : i + 1, docNo: single ? base : lineDocNo(base, i + 1), createdBy: userId,
    })) as never);
    return base;
  }

  const base = d.docBase;
  if (!base) throw new Error("Document number missing");
  const cur = await docLines(tx, base);
  if (!cur.length) throw new Error(`Document ${base} no longer exists`);
  if (action === "delete_doc") {
    await tx.delete(s.expEntries).where(inArray(s.expEntries.id, cur.map((c) => c.id)));
    await tx.delete(s.expAttachments).where(eq(s.expAttachments.docBase, base));
    return base;
  }
  // update_doc: lines with an id are edited, lines without one are added, lines left out are removed
  const keep = new Set(d.lines.filter((l) => l.id !== undefined).map((l) => l.id!));
  for (const l of d.lines) if (l.id !== undefined && !cur.some((c) => c.id === l.id)) throw new Error("A line of this document was changed or removed meanwhile - reopen it");
  const gone = cur.filter((c) => !keep.has(c.id)).map((c) => c.id);
  if (gone.length) await tx.delete(s.expEntries).where(inArray(s.expEntries.id, gone));
  for (const l of d.lines) {
    if (l.id !== undefined) await tx.update(s.expEntries).set({ ...lineValues(l), updatedAt: new Date() } as never).where(eq(s.expEntries.id, l.id));
  }
  if (d.lines.some((l) => l.id === undefined) && !gone.length) await numberFirstLine(tx, base, cur);
  let next = Math.max(0, ...cur.map((c) => c.lineNo ?? 0)) + 1;
  for (const l of d.lines.filter((x) => x.id === undefined)) {
    let docNo = lineDocNo(base, next);
    while (await tx.select({ id: s.expEntries.id }).from(s.expEntries).where(eq(s.expEntries.docNo, docNo)).then((r) => r.length)) docNo = lineDocNo(base, ++next);
    await tx.insert(s.expEntries).values({ ...lineValues(l), docBase: base, lineNo: next, docNo, createdBy: userId } as never);
    next++;
  }
  return base;
}

export async function requestExpDoc(user: User, action: "create_doc" | "update_doc" | "delete_doc", raw: Record<string, unknown>, base?: string | null): Promise<ChangeResult> {
  if (user.role !== "admin" && user.role !== "master") return { ok: false, errors: {}, message: "Only Admin or Master can change Exp." };
  const db = await getDb();
  let before: Record<string, unknown> | null = null;
  let existing: Awaited<ReturnType<typeof docLines>> = [];
  if (action !== "create_doc") {
    if (!base) return { ok: false, errors: {}, message: "Document not found" };
    existing = await docLines(db, base);
    if (!existing.length) return { ok: false, errors: {}, message: "Document not found" };
    before = { docBase: base, lines: existing };
  }
  if (action === "delete_doc") return submit(user, "exp", action, null, { docBase: base, lines: existing } as never, before);
  const n = await normalizeExpDoc(raw, action === "update_doc" ? base ?? null : null);
  if (Object.keys(n.errors).length) return { ok: false, errors: n.errors };
  return submit(user, "exp", action, null, n.data as never, before);
}

// =================================================================== upload: add new documents and / or change existing lines (one transaction)

const EXP_NUM_FIELDS = new Set(["gross", "gst", "tds"]);
/** A field value in a form that compares equal when it means the same (blank = blank, 100 = "100.00"). */
export const fieldKey = (k: string, v: unknown): string => {
  if (v === null || v === undefined || String(v).trim() === "") return "";
  if (EXP_NUM_FIELDS.has(k)) {
    const n = Number(String(v).replace(/[,\s]/g, ""));
    return Number.isFinite(n) ? String(n) : String(v).trim();
  }
  return String(v).trim();
};

export interface ExpUploadUpdate { id: number; docNo: string; values: ExpData; changes: { field: string; from: unknown; to: unknown }[] }
/** New lines added to an EXISTING document (its old lines and their DocNos stay as they are). */
export interface ExpUploadAdd { docBase: string; lines: ExpData[] }
/** Existing entries of different documents that one Group label ties together: they are merged into one document (the lowest id gives its number). */
export interface ExpUploadMerge { ids: number[] }
export interface ExpUploadData { fileName: string; creates: ExpDocData[]; updates: ExpUploadUpdate[]; adds?: ExpUploadAdd[]; merges?: ExpUploadMerge[] }

async function applyBulkUpload(tx: Tx, d: ExpUploadData, before: Record<string, unknown> | null, userId: number): Promise<string> {
  const was = (before?.rows ?? {}) as Record<string, Record<string, unknown>>;
  // one query for all stored lines, not one per row (a file of hundreds of rows would time out)
  const upIds = (d.updates ?? []).map((u) => u.id);
  const curById = new Map<number, ExpRowDb>();
  for (let i = 0; i < upIds.length; i += 500) for (const c of await tx.select().from(s.expEntries).where(inArray(s.expEntries.id, upIds.slice(i, i + 500)))) curById.set(c.id, c);
  // lines getting the same new values (one NOC No on many lines, say) are written in one statement: one per line times out
  const writes = new Map<string, { set: Record<string, unknown>; ids: number[] }>();
  for (const u of d.updates ?? []) {
    const cur = curById.get(u.id);
    if (!cur) throw new Error(`${u.docNo} no longer exists`);
    const old = was[String(u.id)];
    if (old && EXP_FIELDS.some((k) => fieldKey(k, old[k]) !== fieldKey(k, (cur as Record<string, unknown>)[k]))) throw new Error(`${u.docNo} was changed after this upload was prepared - upload again`);
    const set = Object.fromEntries(Object.entries(lineValues(u.values as ExpDocLine)).filter(([k, v]) => fieldKey(k, (cur as Record<string, unknown>)[k]) !== fieldKey(k, v)));
    const same = JSON.stringify(set);
    const w = writes.get(same);
    if (w) w.ids.push(u.id);
    else writes.set(same, { set, ids: [u.id] });
  }
  const now = new Date();
  for (const w of writes.values()) await tx.update(s.expEntries).set({ ...w.set, updatedAt: now } as never).where(inArray(s.expEntries.id, w.ids));
  // documents tied together by a Group label are merged before lines are added to them
  for (const m of d.merges ?? []) await applyMerge(tx, { ids: m.ids });
  // new documents: numbers are handed out in memory (under the same lock as a single entry), lines are inserted in a few big statements
  const creates = (d.creates ?? []) as unknown as ExpDocData[];
  if (creates.length) {
    await tx.execute(sql`select pg_advisory_xact_lock(424243)`);
    const nextNo: Record<string, number> = {};
    for (const prefix of ["Chq-", "RP"]) nextNo[prefix] = await lastNumber(tx, prefix);
    const typed = creates.map((c) => c.docBase).filter((x): x is string => !!x);
    if (typed.length) {
      const clash = await tx.select({ id: s.expEntries.id, b: s.expEntries.docBase, n: s.expEntries.docNo }).from(s.expEntries)
        .where(or(inArray(s.expEntries.docBase, typed), inArray(s.expEntries.docNo, typed))).limit(1);
      if (clash.length) throw new Error(`Document ${clash[0].b ?? clash[0].n} already exists`);
    }
    const rowsToInsert: Record<string, unknown>[] = [];
    for (const c of creates) {
      let base = c.docBase;
      if (!base) {
        const prefix = str(c.lines[0]?.mode).toLowerCase() === "chq" ? "Chq-" : "RP";
        base = `${prefix}${String(++nextNo[prefix]).padStart(5, "0")}`;
      }
      const single = c.lines.length === 1;
      c.lines.forEach((l, i) => rowsToInsert.push({ ...lineValues(l), docBase: base, lineNo: single ? null : i + 1, docNo: single ? base : lineDocNo(base!, i + 1), createdBy: userId }));
    }
    for (let i = 0; i < rowsToInsert.length; i += 200) await tx.insert(s.expEntries).values(rowsToInsert.slice(i, i + 200) as never);
  }
  for (const a of d.adds ?? []) {
    const cur = await docLines(tx, a.docBase);
    if (!cur.length) throw new Error(`Document ${a.docBase} no longer exists`);
    if (cur.length + a.lines.length > MAX_DOC_LINES) throw new Error(`Document ${a.docBase} would have more than ${MAX_DOC_LINES} lines`);
    await numberFirstLine(tx, a.docBase, cur);
    let next = Math.max(0, ...cur.map((c) => c.lineNo ?? 0)) + 1;
    for (const l of a.lines) {
      let docNo = lineDocNo(a.docBase, next);
      while (await tx.select({ id: s.expEntries.id }).from(s.expEntries).where(eq(s.expEntries.docNo, docNo)).then((r) => r.length)) docNo = lineDocNo(a.docBase, ++next);
      await tx.insert(s.expEntries).values({ ...lineValues(l as ExpDocLine), docBase: a.docBase, lineNo: next, docNo, createdBy: userId } as never);
      next++;
    }
  }
  return `${(d.creates ?? []).length} new · ${(d.updates ?? []).length} changed${(d.adds ?? []).length ? ` · lines added to ${(d.adds ?? []).length} existing document(s)` : ""}${(d.merges ?? []).length ? ` · ${(d.merges ?? []).length} group(s) of existing documents merged` : ""}`;
}

/** Master: applied at once. Admin: waits for Master approval. Either way it is one all-or-nothing change in the log. */
export async function requestExpUpload(user: User, data: ExpUploadData, before: Record<string, unknown>): Promise<ChangeResult> {
  if (user.role !== "admin" && user.role !== "master") return { ok: false, errors: {}, message: "Only Admin or Master can upload Exp." };
  if (!data.creates.length && !data.updates.length && !(data.adds ?? []).length && !(data.merges ?? []).length) return { ok: false, errors: {}, message: "Nothing to add or change in this file." };
  try {
    return await submit(user, "exp", "bulk_upload", null, data as unknown as Record<string, unknown>, before);
  } catch (e) {
    return { ok: false, errors: {}, message: (e as Error).message };
  }
}

/** Bkg upload: Master applies at once, Admin waits for Master approval. One all-or-nothing change in the log. */
export async function requestBkgUpload(user: User, data: BkgUploadData): Promise<ChangeResult> {
  if (user.role !== "admin" && user.role !== "master") return { ok: false, errors: {}, message: "Only Admin or Master can upload Bkg." };
  if (!data.creates.length && !data.updates.length) return { ok: false, errors: {}, message: "Nothing to add or change in this file." };
  try {
    return await submit(user, "bkg", "bulk_upload", null, data as unknown as Record<string, unknown>, null);
  } catch (e) {
    return { ok: false, errors: {}, message: (e as Error).message };
  }
}

// =================================================================== merge entries into one document / split a line out

export const MERGE_MIN = 2;
export const MERGE_MAX = 10;
type ExpRowDb = typeof s.expEntries.$inferSelect;
const baseOf = (r: ExpRowDb) => r.docBase ?? r.docNo ?? String(r.id);

/**
 * The entries are put in one document; each keeps its own DocNo (only one without a number gets a line number).
 * The merged document takes the number of `into` (the document of one of the selected entries, chosen by the user);
 * without it, of the entry entered first (lowest id).
 */
export async function previewMerge(db: DB | Tx, ids: number[], into?: string) {
  const uniq = [...new Set(ids)];
  if (uniq.length < MERGE_MIN || uniq.length > MERGE_MAX) return { ok: false as const, message: `Select ${MERGE_MIN} to ${MERGE_MAX} entries` };
  const sel = (await db.select().from(s.expEntries).where(inArray(s.expEntries.id, uniq))).sort((a, b) => a.id - b.id);
  if (sel.length !== uniq.length) return { ok: false as const, message: "Some selected entries no longer exist - reload the list" };
  const bases = [...new Set(sel.map(baseOf))];
  if (into) {
    if (!bases.includes(into)) return { ok: false as const, message: `None of the selected entries belongs to ${into}` };
    sel.sort((a, b) => Number(baseOf(b) === into) - Number(baseOf(a) === into) || a.id - b.id);
  }
  const base = baseOf(sel[0]);
  const cur = await docLines(db, base);
  let next = Math.max(0, ...cur.map((c) => c.lineNo ?? 0));
  const plan = sel.map((r) => {
    const line = baseOf(r) === base && r.lineNo !== null ? r.lineNo : ++next;
    return { id: r.id, from: baseOf(r), was: r.docNo ?? "", will: r.docNo || lineDocNo(base, line), line, row: r };
  });
  const fromBases = [...new Set(sel.map(baseOf).filter((b) => b !== base))];
  const taken = await db.select({ id: s.expEntries.id, docNo: s.expEntries.docNo }).from(s.expEntries).where(inArray(s.expEntries.docNo, plan.map((x) => x.will).filter(Boolean)));
  const clash = taken.find((t) => !uniq.includes(t.id));
  if (clash) return { ok: false as const, message: `The number ${clash.docNo} is already used by another entry; open that document first` };
  return { ok: true as const, base, bases, plan, fromBases };
}

export async function requestMerge(user: User, ids: number[], into?: string): Promise<ChangeResult> {
  if (user.role !== "admin" && user.role !== "master") return { ok: false, errors: {}, message: "Only Admin or Master can change Exp." };
  const db = await getDb();
  const p = await previewMerge(db, ids, into);
  if (!p.ok) return { ok: false, errors: {}, message: p.message };
  const lines = p.plan.map((x) => ({ ...Object.fromEntries(EXP_FIELDS.map((k) => [k, x.row[k] ?? null])), id: x.id, docNo: x.was }));
  return submit(user, "exp", "merge_docs", null, { docBase: p.base, ids: p.plan.map((x) => x.id), mergedBases: p.fromBases, lines } as never, { docBase: p.base, lines: p.plan.map((x) => ({ id: x.id, docNo: x.was })) });
}

async function applyMerge(tx: Tx, d: { ids?: number[]; docBase?: string }): Promise<string> {
  const p = await previewMerge(tx, d.ids ?? [], d.docBase);
  if (!p.ok) throw new Error(p.message);
  for (const x of p.plan) {
    if (x.row.docBase === p.base && x.row.lineNo === x.line && x.will === x.was) continue;
    await tx.update(s.expEntries).set({ docBase: p.base, lineNo: x.line, docNo: x.will, updatedAt: new Date() }).where(eq(s.expEntries.id, x.id));
  }
  // files attached to a document that no longer has any line follow the merged document
  for (const b of p.fromBases) {
    if (!(await docLines(tx, b)).length) await tx.update(s.expAttachments).set({ docBase: p.base }).where(eq(s.expAttachments.docBase, b));
  }
  return p.base;
}

/** Takes one line out of a multi-line document and makes it a document of its own (automatic number). */
export async function requestSplit(user: User, lineId: number): Promise<ChangeResult> {
  if (user.role !== "admin" && user.role !== "master") return { ok: false, errors: {}, message: "Only Admin or Master can change Exp." };
  const db = await getDb();
  const [line] = await db.select().from(s.expEntries).where(eq(s.expEntries.id, lineId));
  if (!line) return { ok: false, errors: {}, message: "Entry not found" };
  const base = baseOf(line);
  const siblings = await docLines(db, base);
  if (siblings.length < 2) return { ok: false, errors: {}, message: "This document has only one line" };
  const row = { ...Object.fromEntries(EXP_FIELDS.map((k) => [k, line[k] ?? null])), id: line.id, docNo: line.docNo };
  return submit(user, "exp", "split_line", null, { docBase: base, lineId, lines: [row] } as never, { docBase: base, lines: siblings.map((x) => ({ id: x.id, docNo: x.docNo })) });
}

async function applySplit(tx: Tx, d: { lineId?: number }): Promise<string> {
  const [line] = await tx.select().from(s.expEntries).where(eq(s.expEntries.id, d.lineId ?? -1));
  if (!line) throw new Error("The line no longer exists");
  if ((await docLines(tx, baseOf(line))).length < 2) throw new Error("The document has only one line now");
  // an entry that came in by a merge goes back to the document of its own DocNo, which stays as it is
  if (line.docNo && !ofDocument(line.docNo, baseOf(line))) {
    const own = homeOf(line.docNo);
    await tx.update(s.expEntries).set({ docBase: own.base, lineNo: own.line, updatedAt: new Date() }).where(eq(s.expEntries.id, line.id));
    return own.base;
  }
  const base = await nextDocBase(tx, line.mode);
  await tx.update(s.expEntries).set({ docBase: base, lineNo: null, docNo: base, updatedAt: new Date() }).where(eq(s.expEntries.id, line.id));
  return base;
}

// =================================================================== put back the DocNos that earlier merges changed (Master only)

export async function previewRestore(db: DB | Tx) {
  const logged = await db.select({ id: s.changeRequests.id, data: s.changeRequests.data }).from(s.changeRequests)
    .where(and(eq(s.changeRequests.entity, "exp"), eq(s.changeRequests.action, "merge_docs"), eq(s.changeRequests.status, "approved")));
  if (!logged.length) return [];
  const merges: MergeLog[] = logged.map((c) => ({ id: c.id, lines: (c.data.lines ?? []) as MergeLog["lines"] }));
  const all = await db.select({ id: s.expEntries.id, docNo: s.expEntries.docNo, docBase: s.expEntries.docBase, lineNo: s.expEntries.lineNo, payDate: s.expEntries.payDate, gross: s.expEntries.gross, narration: s.expEntries.narration }).from(s.expEntries);
  const byId = new Map(all.map((e) => [e.id, e]));
  return planRestore(merges, all).map((r) => ({ ...r, payDate: byId.get(r.id)!.payDate, gross: byId.get(r.id)!.gross, narration: byId.get(r.id)!.narration ?? "" }));
}

export async function requestRestore(user: User, ids: number[]): Promise<ChangeResult> {
  if (user.role !== "master") return { ok: false, errors: {}, message: "Only the Master can change a document number." };
  const db = await getDb();
  const rows = (await previewRestore(db)).filter((r) => ids.includes(r.id) && !r.problem);
  if (!rows.length) return { ok: false, errors: {}, message: "Nothing to restore - reload the page" };
  const cur = await db.select().from(s.expEntries).where(inArray(s.expEntries.id, rows.map((r) => r.id)));
  const byId = new Map(cur.map((e) => [e.id, e]));
  const lines = rows.map((r) => ({ ...Object.fromEntries(EXP_FIELDS.map((k) => [k, byId.get(r.id)![k] ?? null])), id: r.id, docNo: r.old }));
  try {
    return await submit(user, "exp", "restore_docno", null, { docBase: "old Doc Nos", ids: rows.map((r) => r.id), lines } as never, { lines: rows.map((r) => ({ id: r.id, docNo: r.now })) });
  } catch (e) {
    return { ok: false, errors: {}, message: (e as Error).message };
  }
}

async function applyRestore(tx: Tx, d: { ids?: number[] }): Promise<string> {
  const rows = (await previewRestore(tx)).filter((r) => (d.ids ?? []).includes(r.id) && !r.problem);
  if (rows.length !== (d.ids ?? []).length) throw new Error("Some entries changed meanwhile - reload the page");
  const was = await tx.select().from(s.expEntries).where(inArray(s.expEntries.id, rows.map((r) => r.id)));
  // two steps so that a number one entry gives up can be taken by another
  for (const r of rows) await tx.update(s.expEntries).set({ docNo: `~rs${r.id}` }).where(eq(s.expEntries.id, r.id));
  for (const r of rows) await tx.update(s.expEntries).set({ docNo: r.old, docBase: r.docBase, lineNo: r.lineNo, updatedAt: new Date() }).where(eq(s.expEntries.id, r.id));
  // files of an entry that stood alone follow it
  for (const e of was) {
    const to = rows.find((r) => r.id === e.id)!.docBase, from = baseOf(e);
    if (from !== to && !(await docLines(tx, from)).length) await tx.update(s.expAttachments).set({ docBase: to }).where(eq(s.expAttachments.docBase, from));
  }
  return `${rows.length} entries`;
}

// =================================================================== change the number of a document (Master only)

/** The new number of every line: the old base at the start of a line number is replaced (RP00012-03 -> NEW-03); a one-line document becomes the new number. */
export async function previewRename(db: DB | Tx, oldBase: string, typed: string) {
  const newBase = typed.trim();
  if (!validDocBase(newBase)) return { ok: false as const, message: "Use letters, digits and - _ . / only (2 to 40 characters)" };
  if (splitDocNo(newBase).line !== null) return { ok: false as const, message: `${newBase} looks like a line of document ${splitDocNo(newBase).base} - choose a number without a -NN line ending` };
  if (newBase === oldBase) return { ok: false as const, message: "The new number is the same as the current one" };
  const cur = await docLines(db, oldBase);
  if (!cur.length) return { ok: false as const, message: `Document ${oldBase} no longer exists` };
  const single = cur.length === 1 && cur[0].lineNo === null;
  const plan = cur.map((r, i) => {
    const was = r.docNo ?? "";
    let will: string;
    if (single) will = newBase;
    else if (was && ofDocument(was, oldBase)) will = newBase + was.slice(oldBase.length);
    else will = was || lineDocNo(newBase, r.lineNo ?? i + 1);
    return { id: r.id, was, will, row: r };
  });
  const ids = new Set(cur.map((r) => r.id));
  if (new Set(plan.map((p) => p.will.toLowerCase())).size !== plan.length) return { ok: false as const, message: "Two lines would get the same number" };
  const taken = await db.select({ id: s.expEntries.id, docNo: s.expEntries.docNo }).from(s.expEntries)
    .where(or(sql`lower(${s.expEntries.docBase}) = ${newBase.toLowerCase()}`, inArray(sql`lower(${s.expEntries.docNo})`, plan.map((p) => p.will.toLowerCase()))));
  const clash = taken.find((t) => !ids.has(t.id));
  if (clash) return { ok: false as const, message: `The number ${clash.docNo ?? newBase} is already used by another entry` };
  return { ok: true as const, oldBase, newBase, plan };
}

export async function requestRename(user: User, oldBase: string, typed: string): Promise<ChangeResult> {
  if (user.role !== "master") return { ok: false, errors: {}, message: "Only the Master can change a document number." };
  const db = await getDb();
  const p = await previewRename(db, oldBase, typed);
  if (!p.ok) return { ok: false, errors: { docNo: p.message }, message: p.message };
  const lines = p.plan.map((x) => ({ ...Object.fromEntries(EXP_FIELDS.map((k) => [k, x.row[k] ?? null])), id: x.id, docNo: x.will }));
  try {
    return await submit(user, "exp", "rename_docno", null, { docBase: p.newBase, fromBase: p.oldBase, newBase: p.newBase, lines } as never, { docBase: p.oldBase, lines: p.plan.map((x) => ({ id: x.id, docNo: x.was })) });
  } catch (e) {
    return { ok: false, errors: {}, message: (e as Error).message };
  }
}

async function applyRename(tx: Tx, d: { fromBase?: string; newBase?: string }): Promise<string> {
  const p = await previewRename(tx, d.fromBase ?? "", d.newBase ?? "");
  if (!p.ok) throw new Error(p.message);
  // two steps so that a line number never clashes with another line of the same document on the way
  for (const x of p.plan) await tx.update(s.expEntries).set({ docNo: `~rn${x.id}` }).where(eq(s.expEntries.id, x.id));
  for (const x of p.plan) {
    await tx.update(s.expEntries).set({ docBase: p.newBase, docNo: x.will, lineNo: p.plan.length === 1 && x.will === p.newBase ? null : ofDocument(x.will, p.newBase) ? splitDocNo(x.will).line ?? x.row.lineNo : x.row.lineNo, updatedAt: new Date() }).where(eq(s.expEntries.id, x.id));
  }
  await tx.update(s.expAttachments).set({ docBase: p.newBase }).where(eq(s.expAttachments.docBase, p.oldBase));
  return p.newBase;
}

// =================================================================== shared request / approval

async function applyEntity(tx: Tx, entity: string, action: string, targetId: number | null, data: Record<string, unknown>, userId: number, before: Record<string, unknown> | null) {
  if (entity === "bkg") return applyBkgUpload(tx, data as unknown as BkgUploadData, userId);
  return entity === "exp" ? applyExp(tx, action, targetId, data as ExpData, userId, before) : applyEmp(tx, action, data);
}

async function submit(user: User, entity: "exp" | "emp" | "bkg", action: string, targetId: number | null, data: Record<string, unknown>, before: Record<string, unknown> | null): Promise<ChangeResult> {
  const db = await getDb();
  if (user.role === "master") {
    const ref = await db.transaction(async (tx) => {
      const ref = await applyEntity(tx, entity, action, targetId, data, user.id, before);
      await tx.insert(s.changeRequests).values({
        entity, action, targetId, data, before, status: "approved", requestedBy: user.id, decidedBy: user.id, decidedAt: new Date(), resultRef: ref, comment: "Done directly by Master",
      });
      return ref;
    });
    return { ok: true, applied: true, ref };
  }
  const [cr] = await db.insert(s.changeRequests).values({ entity, action, targetId, data, before, status: "pending", requestedBy: user.id }).returning();
  await notifyMaster(cr.id, entity, action, user.name, data, "is waiting for your approval");
  return { ok: true, id: cr.id };
}

function summary(entity: string, action: string, d: Record<string, unknown>) {
  if (action === "bulk_upload" && entity === "emp") return `Emp upload ${esc(d.fileName)} — ${empUploadCounts(d.items as EmpUploadItem[])}`;
  if (action === "bulk_upload") return `Upload ${esc(d.fileName)} — ${(d.creates as unknown[] | undefined)?.length ?? 0} new ${entity === "bkg" ? "booking(s)" : "document(s)"}, ${(d.updates as unknown[] | undefined)?.length ?? 0} changed ${entity === "bkg" ? "booking(s)" : "line(s)"}`;
  if (entity === "exp" && Array.isArray(d.lines)) {
    const ls = d.lines as ExpDocLine[];
    const net = ls.reduce((a, l) => a + (l.rp === "Receipt" ? 1 : -1) * (Number(l.gross) || 0), 0);
    return `${ACTION_LABEL[action]} — ${esc(d.docBase ?? "(new number)")} · ${ls.length} lines · net ₹${net}`;
  }
  if (entity === "exp")
    return `${ACTION_LABEL[action]} — ${esc(d.head)} · ${esc(d.mode)} · ${esc(d.rp)} ₹${esc(d.gross)} · ${esc(d.bkgId ?? "")} ${esc(d.emp)} · ${esc(d.payDate)}`;
  return `${ACTION_LABEL[action]} — ${esc(d.emp)}${d.effectiveFrom ? ` from ${esc(d.effectiveFrom)}` : ""}${d.exitDate ? ` exit on ${esc(d.exitDate)}` : ""}${d.rejoinDate ? ` rejoins ${esc(d.rejoinDate)}` : ""}`;
}

async function notifyMaster(id: number, entity: string, action: string, who: string, d: Record<string, unknown>, what: string) {
  await sendMail({
    to: (await usersByRole("master")).map((u) => u.email),
    subject: `[Approval needed] ${ENTITY_LABEL[entity]} change #${id} from ${who}`,
    html: `<p>${esc(who)}'s ${ENTITY_LABEL[entity]} change ${what}.</p><p>${summary(entity, action, d)}</p><p><a href="${appUrl(`/changes/${id}`)}">Open change #${id}</a></p>`,
  });
}

export async function decideChange(user: User, id: number, approve: boolean, comment: string): Promise<ChangeResult> {
  if (user.role !== "master") return { ok: false, errors: {}, message: "Only Master can approve." };
  if (!approve && !comment.trim()) return { ok: false, errors: { comment: "Add a comment explaining why" } };
  const db = await getDb();
  const [cr] = await db.select().from(s.changeRequests).where(eq(s.changeRequests.id, id));
  if (!cr || cr.status !== "pending") return { ok: false, errors: {}, message: "This change is not pending." };
  let ref: string | null = null;
  try {
    await db.transaction(async (tx) => {
      if (approve) ref = await applyEntity(tx, cr.entity, cr.action, cr.targetId, cr.data, cr.requestedBy, cr.before ?? null);
      await tx.update(s.changeRequests).set({ status: approve ? "approved" : "rejected", decidedBy: user.id, decidedAt: new Date(), comment: comment || null, resultRef: ref }).where(eq(s.changeRequests.id, id));
    });
  } catch (err) {
    return { ok: false, errors: {}, message: `Could not apply: ${(err as Error).message}` };
  }
  const [req] = await db.select().from(s.users).where(eq(s.users.id, cr.requestedBy));
  await sendMail({
    to: req?.email ?? [],
    subject: `${ENTITY_LABEL[cr.entity]} change #${id} ${approve ? "approved" : "rejected"}${ref ? ` — ${ref}` : ""}`,
    html: `<p>${esc(user.name)} ${approve ? "approved" : "rejected"} your change.</p><p>${summary(cr.entity, cr.action, cr.data)}</p>${comment ? `<p><b>Comment:</b> ${esc(comment)}</p>` : ""}<p><a href="${appUrl(`/changes/${id}`)}">Open change #${id}</a></p>`,
  });
  return { ok: true, id, ref: ref ?? undefined };
}

export async function nudgeChange(user: User, id: number): Promise<ChangeResult> {
  const db = await getDb();
  const [cr] = await db.select().from(s.changeRequests).where(eq(s.changeRequests.id, id));
  if (!cr || cr.status !== "pending" || cr.requestedBy !== user.id) return { ok: false, errors: {}, message: "Nothing to nudge." };
  if (cr.lastNudgeAt && Date.now() - cr.lastNudgeAt.getTime() < NUDGE_HOURS * 3600_000)
    return { ok: false, errors: {}, message: `Already nudged — try again after ${NUDGE_HOURS} hours.` };
  await db.update(s.changeRequests).set({ lastNudgeAt: new Date() }).where(eq(s.changeRequests.id, id));
  await notifyMaster(id, cr.entity, cr.action, user.name, cr.data, "is still waiting (reminder)");
  return { ok: true, id };
}

export async function withdrawChange(user: User, id: number): Promise<ChangeResult> {
  const db = await getDb();
  const res = await db.update(s.changeRequests).set({ status: "withdrawn", decidedAt: new Date() })
    .where(and(eq(s.changeRequests.id, id), eq(s.changeRequests.requestedBy, user.id), eq(s.changeRequests.status, "pending"))).returning();
  return res.length ? { ok: true, id } : { ok: false, errors: {}, message: "Cannot withdraw." };
}

export { todayIso };
