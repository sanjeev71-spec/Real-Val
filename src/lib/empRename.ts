import "server-only";
// Change an employee's code and / or name everywhere "Name~Code" (or the bare code) is stored, in one transaction.
import { eq, inArray, sql } from "drizzle-orm";
import { getDb, schema as s, type DB } from "./db";
import { COMPANY } from "./company";
import { resyncEmployees } from "./empSync";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export interface RenameCount { place: string; rows: number }
export type RenameResult = { ok: true; applied: boolean; from: string; to: string; counts: RenameCount[] } | { ok: false; message: string };

/** Write many rows of one column in a few statements (one statement per row is too slow on a big table). Names are fixed in this file. */
async function bulk(tx: Tx, table: string, idCol: string, idCast: "int" | "text", col: string, cast: "text" | "jsonb", rows: { id: number | string; v: string }[]) {
  for (let i = 0; i < rows.length; i += 300) {
    const vals = sql.join(rows.slice(i, i + 300).map((r) => sql`(${r.id}::${sql.raw(idCast)}, ${r.v}::${sql.raw(cast)})`), sql`, `);
    await tx.execute(sql`update ${sql.raw(table)} t set ${sql.raw(col)} = v.val from (values ${vals}) as v(id, val) where t.${sql.raw(idCol)} = v.id`);
  }
}

const codeOf = (v: string) => (v.split("~")[1] ?? "").trim();

/** Rename "Name~Code" values: a string whose code part is the old code becomes the new "Name~Code". */
function renamer(oldCode: string, to: string, newCode: string) {
  const oc = oldCode.toLowerCase();
  const full = (v: unknown): string | null => (typeof v === "string" && v.includes("~") && codeOf(v).toLowerCase() === oc ? to : null);
  /** Bare code (projections, a target downline typed as a code). */
  const bare = (v: unknown): string | null => (typeof v === "string" && v.trim().toLowerCase() === oc ? newCode : null);
  const either = (v: unknown) => full(v) ?? bare(v);
  /** Chain path "TV0015>TV0022": the old code among the codes. */
  const chain = (v: unknown): string | null => {
    if (typeof v !== "string" || !v) return null;
    const parts = v.split(">");
    if (!parts.some((p) => p.trim().toLowerCase() === oc)) return null;
    return parts.map((p) => (p.trim().toLowerCase() === oc ? newCode : p)).join(">");
  };
  /** Any string value anywhere in a JSON object that is the old "Name~Code"; returns null when nothing changed. */
  const deep = <T,>(obj: T): T | null => {
    let changed = false;
    const walk = (x: unknown): unknown => {
      if (typeof x === "string") { const r = full(x); if (r !== null && r !== x) { changed = true; return r; } return x; }
      if (Array.isArray(x)) return x.map(walk);
      if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
      return x;
    };
    const out = walk(obj) as T;
    return changed ? out : null;
  };
  return { full, either, chain, deep };
}

/** Preview (apply = false) or apply the change of an employee's code and / or name. Master only (checked by the caller). */
export async function renameEmployee(oldCodeIn: string, newNameIn: string, newCodeIn: string, apply: boolean, userId: number | null): Promise<RenameResult> {
  const oldCode = oldCodeIn.trim(), newName = newNameIn.trim().replace(/\s+/g, " "), newCode = newCodeIn.trim();
  if (!newName || !newCode) return { ok: false, message: "Type the name and the code." };
  if (/[~>]/.test(newName) || /[~>\s]/.test(newCode)) return { ok: false, message: "The name cannot contain ~ or >, and the code cannot contain ~, > or spaces." };
  const db = await getDb();
  const emps = await db.select({ id: s.employees.id, emp: s.employees.emp }).from(s.employees);
  const mine = emps.filter((e) => codeOf(e.emp).toLowerCase() === oldCode.toLowerCase());
  if (!mine.length) return { ok: false, message: "Employee not found." };
  const from = mine[0].emp, to = `${newName}~${newCode}`;
  if (from === to) return { ok: false, message: "Nothing to change: the name and code are the same as now." };
  if (newCode.toLowerCase() !== oldCode.toLowerCase() && emps.some((e) => codeOf(e.emp).toLowerCase() === newCode.toLowerCase()))
    return { ok: false, message: `Code ${newCode} already belongs to another employee.` };
  if (oldCode.toLowerCase() === COMPANY.topCode.toLowerCase() && newCode.toLowerCase() !== oldCode.toLowerCase())
    return { ok: false, message: `${oldCode} is the top of the hierarchy, fixed in the app's settings; its code cannot be changed here (the name can).` };
  const pendingEmp = (await db.select({ id: s.changeRequests.id, data: s.changeRequests.data }).from(s.changeRequests)
    .where(inArray(s.changeRequests.status, ["pending", "returned"]))).filter((c) => JSON.stringify(c.data).toLowerCase().includes(`~${oldCode.toLowerCase()}"`) || String((c.data as Record<string, unknown>).code ?? "").toLowerCase() === oldCode.toLowerCase());

  const R = renamer(oldCode, to, newCode);
  const counts: RenameCount[] = [];
  const run = async (tx: Tx | Awaited<ReturnType<typeof getDb>>, write: boolean) => {
    const add = (place: string, rows: number) => { if (rows) counts.push({ place, rows }); };
    // Emp: own rows, reporting head and director of others, chain paths
    const er = await tx.select({ id: s.employees.id, emp: s.employees.emp, rh: s.employees.reportingHead, dir: s.employees.director, ch: s.employees.chainPath }).from(s.employees);
    let own = 0, rh = 0, other = 0;
    const W = { emp: [] as { id: number; v: string }[], reporting_head: [] as { id: number; v: string }[], director: [] as { id: number; v: string }[], chain_path: [] as { id: number; v: string }[] };
    for (const r of er) {
      const e = R.full(r.emp), h = R.full(r.rh), d = R.full(r.dir), c = R.chain(r.ch);
      if (e) own++;
      if (h) rh++;
      if (!e && (d || c)) other++;
      if (e) W.emp.push({ id: r.id, v: e });
      if (h) W.reporting_head.push({ id: r.id, v: h });
      if (d) W.director.push({ id: r.id, v: d });
      if (c) W.chain_path.push({ id: r.id, v: c });
    }
    if (write) for (const [col, rows] of Object.entries(W)) await bulk(tx as Tx, "employees", "id", "int", col, "text", rows);
    add("Emp: this employee's history rows", own);
    add("Emp: people reporting to them (Reporting head)", rh);
    add("Emp: rows with them as Director / in the reporting chain", other);
    // Bkg (stored input columns, e.g. Emp) and form submissions
    const bk = await tx.select({ id: s.bookings.id, data: s.bookings.data }).from(s.bookings);
    const wb: { id: number; v: string }[] = [];
    for (const r of bk) { const d = R.deep(r.data); if (d) wb.push({ id: r.id, v: JSON.stringify(d) }); }
    const nb = wb.length;
    if (write) await bulk(tx as Tx, "bookings", "id", "int", "data", "jsonb", wb);
    add("Bkg: bookings (Emp and other employee columns)", nb);
    const sb = await tx.select({ id: s.submissions.id, data: s.submissions.data }).from(s.submissions);
    let ns = 0;
    for (const r of sb) { const d = R.deep(r.data); if (d) { ns++; if (write) await tx.update(s.submissions).set({ data: d }).where(eq(s.submissions.id, r.id)); } }
    add(`${COMPANY.form} submissions`, ns);
    // Exp
    const ex = await tx.select({ id: s.expEntries.id, emp: s.expEntries.emp, rel: s.expEntries.relatedEmpName }).from(s.expEntries);
    let ne = 0;
    const we: { id: number; v: string }[] = [], wl: { id: number; v: string }[] = [];
    for (const r of ex) {
      const e = R.full(r.emp), l = R.full(r.rel);
      if (e) we.push({ id: r.id, v: e });
      if (l) wl.push({ id: r.id, v: l });
      if (e || l) ne++;
    }
    if (write) { await bulk(tx as Tx, "exp_entries", "id", "int", "emp", "text", we); await bulk(tx as Tx, "exp_entries", "id", "int", "related_emp_name", "text", wl); }
    add("Exp: entries (Emp / Sub-Ledger)", ne);
    const dr = await tx.select({ id: s.expDrafts.id, data: s.expDrafts.data }).from(s.expDrafts);
    let nd = 0;
    for (const r of dr) { const d = R.deep(r.data); if (d) { nd++; if (write) await tx.update(s.expDrafts).set({ data: d }).where(eq(s.expDrafts.id, r.id)); } }
    add("Exp: saved drafts", nd);
    // user logins
    const us = await tx.select({ id: s.users.id, e: s.users.empCode }).from(s.users);
    let nu = 0;
    for (const r of us) { const e = R.full(r.e); if (e) { nu++; if (write) await tx.update(s.users).set({ empCode: e }).where(eq(s.users.id, r.id)); } }
    add("User logins linked to them", nu);
    // override rules
    const ov = await tx.select().from(s.overrideRules);
    let no = 0;
    for (const r of ov) {
      const set: Record<string, string> = {};
      for (const k of ["overrideEmployee", "excludeDirector", "targetDirector", "targetDownline"] as const) { const v = R.either(r[k]); if (v) set[k] = v; }
      if (Object.keys(set).length) { no++; if (write) await tx.update(s.overrideRules).set(set).where(eq(s.overrideRules.id, r.id)); }
    }
    add("Override rules", no);
    // projection (bare code)
    const pj = await tx.select({ id: s.projections.id, c: s.projections.empCode }).from(s.projections);
    let np = 0;
    for (const r of pj) { if (r.c.trim().toLowerCase() === oldCode.toLowerCase()) { np++; if (write) await tx.update(s.projections).set({ empCode: newCode }).where(eq(s.projections.id, r.id)); } }
    add("Projection rows", np);
    // booking history (movement report)
    const sn = await tx.select({ id: s.bookingSnapshots.bkgId, d: s.bookingSnapshots.director }).from(s.bookingSnapshots);
    const wsn: { id: string; v: string }[] = [];
    for (const r of sn) { const d = R.full(r.d); if (d) wsn.push({ id: r.id, v: d }); }
    const nsn = wsn.length;
    if (write) await bulk(tx as Tx, "booking_snapshots", "bkg_id", "text", "director", "text", wsn);
    const ev = await tx.select({ id: s.bookingEvents.id, d: s.bookingEvents.director }).from(s.bookingEvents);
    const wev: { id: number; v: string }[] = [];
    for (const r of ev) { const d = R.full(r.d); if (d) wev.push({ id: r.id, v: d }); }
    const nev = wev.length;
    if (write) await bulk(tx as Tx, "booking_events", "id", "int", "director", "text", wev);
    add("Booking movement history", nsn + nev);
    // pending Exp change requests that carry the name (Emp requests block the change, below)
    const cr = await tx.select({ id: s.changeRequests.id, entity: s.changeRequests.entity, data: s.changeRequests.data, before: s.changeRequests.before }).from(s.changeRequests)
      .where(inArray(s.changeRequests.status, ["pending", "returned"]));
    let nc = 0;
    for (const r of cr) {
      if (r.entity !== "exp") continue;
      const d = R.deep(r.data), b = r.before ? R.deep(r.before) : null;
      if (d || b) { nc++; if (write) await tx.update(s.changeRequests).set({ ...(d ? { data: d } : {}), ...(b ? { before: b } : {}) }).where(eq(s.changeRequests.id, r.id)); }
    }
    add("Exp changes waiting for approval", nc);
    if (write) {
      await resyncEmployees(tx as Tx);
      await tx.insert(s.auditLog).values({ userId, action: "emp.rename", detail: { from, to, counts } });
    }
  };

  if (pendingEmp.some((c) => c)) {
    const ids = pendingEmp.map((c) => `#${c.id}`).join(", ");
    if (apply) return { ok: false, message: `Emp changes for this employee are waiting for approval (${ids}). Approve or reject them first.` };
  }
  if (!apply) {
    await run(db, false);
    if (pendingEmp.length) counts.push({ place: `Emp changes waiting for approval (${pendingEmp.map((c) => `#${c.id}`).join(", ")}): approve or reject them before applying`, rows: pendingEmp.length });
    return { ok: true, applied: false, from, to, counts };
  }
  await db.transaction(async (tx) => run(tx, true));
  return { ok: true, applied: true, from, to, counts };
}
