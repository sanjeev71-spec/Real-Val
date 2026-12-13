import "server-only";
import { computedBookings } from "./data";
import { SOLD_STATUSES, isMatured } from "./fields";

// Builder receivable: what the company has earned from each builder (Live and Not Live bookings), what has come in and what is still due.
// Builder -> Project -> Booking, with subtotals. The figures are the Bkg columns (PendDue = revenue earned on the RA basis - everything received).

export const BR_FIELDS = ["coRev", "earned", "fromClient", "builderPaid", "comm", "noc", "billRecd", "pend", "fut", "billed", "billOS", "over"] as const;
export type BrField = (typeof BR_FIELDS)[number];
export type BrTotals = Record<BrField, number>;
export interface BrRow extends BrTotals {
  bkgId: string; client: string; unit: string; director: string; status: string; rcra: string; raPct: number;
}
export interface BrProject { name: string; rows: BrRow[]; tot: BrTotals }
export interface BrBuilder { name: string; projects: BrProject[]; tot: BrTotals }
export interface BrReport {
  builders: BrBuilder[]; total: BrTotals; count: number;
  options: { builders: string[]; projects: string[]; directors: string[] };
}
export interface BrFilter { builder?: string; project?: string; director?: string; show?: string }

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const t = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const zero = (): BrTotals => ({ coRev: 0, earned: 0, fromClient: 0, builderPaid: 0, comm: 0, noc: 0, billRecd: 0, pend: 0, fut: 0, billed: 0, billOS: 0, over: 0 });
/** Builder Paid and Over-received are held as negatives; the report shows them as positive amounts. */
const pos = (v: unknown) => { const x = n(v); return x === 0 ? 0 : -x; };
const add = (a: BrTotals, b: BrTotals) => { for (const k of BR_FIELDS) a[k] += b[k]; };
const same = (a: string, b?: string) => !b || a.toLowerCase() === b.trim().toLowerCase();

/** show = "pending" (default: only bookings with something due or billed and unpaid) or "all" (every Live / Not Live booking). */
export async function builderReceivable(f: BrFilter = {}): Promise<BrReport> {
  const all = (await computedBookings()).filter((r) => SOLD_STATUSES.includes(t(r.FormStatus)) && (!isMatured(r.FormStatus) || Math.abs(n(r.BillOS)) >= 0.5));
  const options = {
    builders: [...new Set(all.map((r) => t(r.Builder)).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    projects: [...new Set(all.filter((r) => same(t(r.Builder), f.builder)).map((r) => t(r.Project)).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    directors: [...new Set(all.map((r) => t(r.Director)).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
  };
  const pendingOnly = (f.show ?? "pending") !== "all";
  const byBuilder = new Map<string, Map<string, BrRow[]>>();
  for (const r of all) {
    const builder = t(r.Builder) || "(no builder)", project = t(r.Project) || "(no project)", director = t(r.Director);
    if (!same(builder, f.builder) || !same(project, f.project) || !same(director, f.director)) continue;
    const row: BrRow = {
      bkgId: t(r.BkgID) || "(no BkgID)", client: t(r.Client), unit: t(r.UnitNo), director: director.split("~")[0], status: t(r.FormStatus),
      rcra: t(r["RC/RA"]), raPct: n(r["RA%"]),
      coRev: n(r.CoRev), earned: n(r.CoRevRA), fromClient: n(r.RecdFromClient), builderPaid: pos(r.BuilderDep), comm: n(r.CommRecd), noc: n(r.RecdNOC), billRecd: n(r.CommBilled), pend: n(r.PendDue), fut: n(r.FutDue), billed: n(r.BillGSTTDS), billOS: n(r.BillOS), over: pos(r.OverRecd),
    };
    if (pendingOnly && row.pend < 0.5 && row.billOS < 0.5) continue;
    const projects = byBuilder.get(builder) ?? new Map<string, BrRow[]>();
    projects.set(project, [...(projects.get(project) ?? []), row]);
    byBuilder.set(builder, projects);
  }
  const total = zero();
  let count = 0;
  const builders: BrBuilder[] = [...byBuilder.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, ps]) => {
    const btot = zero();
    const projects: BrProject[] = [...ps.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([pname, rows]) => {
      const tot = zero();
      rows.sort((a, b) => b.pend - a.pend || a.bkgId.localeCompare(b.bkgId, undefined, { numeric: true }));
      for (const r of rows) add(tot, r);
      add(btot, tot);
      count += rows.length;
      return { name: pname, rows, tot };
    });
    add(total, btot);
    return { name, projects, tot: btot };
  });
  return { builders, total, count, options };
}

export const BR_COLUMNS: [BrField, string][] = [
  ["coRev", "Company revenue"], ["earned", "Earned (RA basis)"], ["fromClient", "Client money"], ["builderPaid", "Builder paid"], ["comm", "Brokerage recd"], ["noc", "NOC recd"], ["billRecd", "Billing recd"], ["pend", "Pending due"], ["fut", "Future due"],
  ["billed", "Billed (net)"], ["billOS", "Billed outstanding"], ["over", "Over-received"],
];
