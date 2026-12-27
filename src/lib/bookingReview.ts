// Search and roll-ups of the Booking review page (/reports/booking-review).
import { filterBkg, sortBkgByDate } from "./bkgFilter";

type Row = Record<string, unknown>;
const text = (v: unknown) => String(v ?? "").trim();

export const REVIEW_FIELDS: [string, string][] = [["BkgID", "BkgID"], ["Client", "Client name"], ["Project", "Project"], ["Builder", "Builder"], ["UnitNo", "UnitNo"], ["Director", "Director"]];

/**
 * Bookings matching every box that is filled (none filled = none). status holds the ticked FormStatus values joined by "|":
 * a booking with any one of them matches. BkgID takes one or more ids separated by comma or space:
 * a full id shows only that booking ("X1" must not bring in "X10"); a part of an id matches every id containing it.
 */
export function reviewBookings<T extends Row>(rows: T[], get: (k: string) => string | null | undefined): T[] {
  const g = (k: string) => (get(k) ?? "").trim();
  const statuses = new Set(g("status").toLowerCase().split("|").map((x) => x.trim()).filter(Boolean));
  if (!statuses.size && !REVIEW_FIELDS.some(([k]) => g(k))) return [];
  let found = filterBkg(rows, (k) => (k !== "BkgID" && REVIEW_FIELDS.some(([f]) => f === k) ? g(k) : ""));
  if (statuses.size) found = found.filter((r) => statuses.has(text(r.FormStatus).toLowerCase()));
  const ids = g("BkgID").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  if (ids.length) {
    const all = new Set(rows.map((r) => text(r.BkgID).toLowerCase()));
    found = found.filter((r) => {
      const id = text(r.BkgID).toLowerCase();
      return ids.some((x) => (all.has(x) ? id === x : id.includes(x)));
    });
  }
  return sortBkgByDate(found, "desc");
}

/** Exp lines of those bookings, in the order given (latest pay date first). */
export function reviewExp<T extends Row>(exp: T[], bookings: Row[]): T[] {
  const ids = new Set(bookings.map((b) => text(b.BkgID).toLowerCase()));
  return exp.filter((e) => ids.has(text(e.BkgID).toLowerCase()));
}

/** Employees connected with a booking and how ("Associate", "Director", "L1", "Override"), one row per employee code. */
export function reviewPeople(bookings: Row[]): { code: string; name: string; roles: string[] }[] {
  const m = new Map<string, { code: string; name: string; roles: string[] }>();
  const keys: [string, string][] = [["Emp", "Associate"], ["Director", "Director"], ["L0_Emp", "L0"], ["L1_Emp", "L1"], ["L2_Emp", "L2"], ["L3_Emp", "L3"], ["L4_Emp", "L4"], ["Override_Emp", "Override"]];
  for (const [key, role] of keys) {
    for (const b of bookings) {
      const [name, code = ""] = text(b[key]).split("~");
      if (!code) continue;
      const x = m.get(code.toLowerCase()) ?? { code, name, roles: [] };
      if (!x.roles.includes(role)) x.roles.push(role);
      m.set(code.toLowerCase(), x);
    }
  }
  return [...m.values()];
}

export const DEFAULT_STATUS = "live|not live";

/**
 * The boxes as read from the address. Live and Not Live are ticked until the form is sent with something else
 * (st marks a sent form, so that unticking every status means "all"). The default ticks alone do not start a search.
 */
export function reviewQuery(params: Record<string, string | string[] | undefined>): { q: Record<string, string>; searched: boolean } {
  const q: Record<string, string> = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v.join("|") : v ?? ""]));
  const sent = q.st === "1" || q.status !== undefined;
  if (!sent) q.status = DEFAULT_STATUS;
  const searched = REVIEW_FIELDS.some(([k]) => (q[k] ?? "").trim() !== "") || (sent && (q.status ?? "") !== "");
  return { q, searched };
}
