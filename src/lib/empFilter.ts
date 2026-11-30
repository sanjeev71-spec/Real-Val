// Filters of the Emp list (Emp tab), shared by the page and its "Download filtered list" export.
import { currentPeriods, employeesWithCalc, todayIso } from "./data";

export type EmpRowCalc = Awaited<ReturnType<typeof employeesWithCalc>>[number];
export const EMP_FILTER_KEYS = ["emp", "dir", "rh", "branch", "type", "gender", "status", "dojFrom", "dojTo", "los"] as const;
export type EmpFilter = Partial<Record<(typeof EMP_FILTER_KEYS)[number] | "all", string>>;

/** Length of service bands, in months (from DOJ to the exit date, or today). */
export const LOS: { key: string; label: string; min: number; max: number }[] = [
  { key: "0-3", label: "Under 3 months", min: 0, max: 3 },
  { key: "3-6", label: "3 to 6 months", min: 3, max: 6 },
  { key: "6-12", label: "6 to 12 months", min: 6, max: 12 },
  { key: "12-24", label: "1 to 2 years", min: 12, max: 24 },
  { key: "24-60", label: "2 to 5 years", min: 24, max: 60 },
  { key: "60+", label: "5 years and more", min: 60, max: Infinity },
];
export const STATUSES = ["Active", "Inactive", "All"] as const;

/** Whole months between two ISO dates. */
function monthsBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split("-").map(Number), [y2, m2, d2] = b.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}
export const losText = (m: number) => (m < 12 ? `${m} m` : `${Math.floor(m / 12)} y ${m % 12} m`);
/** Active = no exit date on the employee's latest period. */
export const isActive = (r: EmpRowCalc) => r.changeDateTo === null;

/** Status asked for: Active by default; the older "include people who left" link (all=1) means All. */
export const statusOf = (f: EmpFilter): string => ((STATUSES as readonly string[]).includes(f.status ?? "") ? f.status! : f.all ? "All" : "Active");

/** Latest period of every employee, filtered. `pool` = the people of the chosen status (the dropdowns list their values). */
export async function filterEmployees(f: EmpFilter) {
  const rows = currentPeriods(await employeesWithCalc());
  const today = todayIso();
  const st = statusOf(f);
  const pool = rows.filter((r) => st === "All" || (st === "Active") === isActive(r));
  const service = (r: EmpRowCalc) => (r.doj ? Math.max(0, monthsBetween(String(r.doj), String(r.changeDateTo ?? today))) : null);
  const lc = (x: unknown) => String(x ?? "").trim().toLowerCase();
  const same = (x: unknown, v?: string) => !v || lc(x) === lc(v);
  const band = LOS.find((b) => b.key === f.los);
  const n = lc(f.emp);
  const shown = pool.filter((r) => {
    if (n && !lc(r.emp).includes(n)) return false;
    if (!same(r.calc.director, f.dir) || !same(r.reportingHead, f.rh) || !same(r.branch, f.branch) || !same(r.type, f.type) || !same(r.gender, f.gender)) return false;
    if ((f.dojFrom || f.dojTo) && !r.doj) return false;
    if (f.dojFrom && String(r.doj) < f.dojFrom) return false;
    if (f.dojTo && String(r.doj) > f.dojTo) return false;
    if (band) {
      const m = service(r);
      if (m === null || m < band.min || m >= band.max) return false;
    }
    return true;
  });
  return { pool, shown, service, status: st };
}
