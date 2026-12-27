import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { computedBookings, employeesWithCalc, expWithCalc } from "@/lib/data";
import { bkgHistory } from "@/lib/bkgHistory";
import { eventGroups, syncBookingEventsQuietly } from "@/lib/bookingEvents";
import { REVIEW_FIELDS, expByHeadMode, reviewBookings, reviewExp, reviewPeople } from "@/lib/bookingReview";
import { BkgTable } from "@/components/BkgTable";
import { BookingView } from "@/components/BookingView";
import { EventTable } from "@/components/EventTable";
import { ExpTable } from "@/components/ExpTable";
import { fmtDate, fmtNum } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FULL_LIMIT = 10; // full details, history and employees are shown up to this many bookings
const LIST_LIMIT = 200;
const EXP_LIMIT = 500;

const sum = (rows: Record<string, unknown>[], k: string) => rows.reduce((t, r) => t + (typeof r[k] === "number" ? (r[k] as number) : 0), 0);
const title = (r: Record<string, unknown>) => [r.BkgID, r.Client, r.Builder, r.Project, r.UnitNo].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ~ ");

export default async function BookingReview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser(["master", "admin"]);
  const q = await searchParams;
  const searched = REVIEW_FIELDS.some(([k]) => (q[k] ?? "").trim());
  const all = await computedBookings();
  const found = reviewBookings(all, (k) => q[k]);
  const tooMany = found.length > LIST_LIMIT;
  const full = found.length > 0 && found.length <= FULL_LIMIT;
  const exp = found.length && !tooMany ? reviewExp(await expWithCalc(), found) : [];
  const heads = expByHeadMode(exp);
  // Emp history follows the Emp page: not for Admin
  const people = full && user.role === "master" ? reviewPeople(found) : [];
  const periods = people.length ? await employeesWithCalc() : [];
  if (full) await syncBookingEventsQuietly();
  const trail = full
    ? await Promise.all(found.map(async (r) => ({ history: await bkgHistory(String(r.BkgID)), events: await eventGroups({ bkgId: String(r.BkgID) }) })))
    : [];
  const suggest = (k: string) => [...new Set(all.map((r) => String(r[k] ?? "").trim()).filter(Boolean))].sort();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Booking review</h1>
        <p className="text-sm text-[var(--muted)]">Fill any one box or a combination: bookings, their Exp entries, change history and the employees connected with them.</p>
      </div>

      <form method="get" className="card flex flex-wrap items-end gap-3 py-3">
        {REVIEW_FIELDS.map(([k, label]) => (
          <div key={k} className="min-w-[10rem] flex-1">
            <label className="label" htmlFor={`r-${k}`}>{label}</label>
            <input id={`r-${k}`} name={k} className="input" placeholder="contains…" defaultValue={q[k] ?? ""} list={k === "Client" || k === "Project" || k === "Builder" ? `dl-${k}` : undefined} />
          </div>
        ))}
        {(["Client", "Project", "Builder"] as const).map((k) => (
          <datalist key={k} id={`dl-${k}`}>{suggest(k).map((v) => <option key={v} value={v} />)}</datalist>
        ))}
        <button className="btn btn-primary">Show</button>
        {searched && <Link className="btn" href="/reports/booking-review">Clear</Link>}
      </form>

      {searched && found.length === 0 && <div className="card text-sm">No booking matches.</div>}
      {tooMany && <div className="card border-amber-300 bg-amber-50 text-sm">{found.length.toLocaleString("en-IN")} bookings match. Fill one more box to bring it to {LIST_LIMIT} or fewer.</div>}

      {found.length > 0 && !tooMany && (
        <>
          <div className="card flex flex-wrap gap-x-10 gap-y-2 text-sm">
            {([["Bookings", found.length], ["TC incl. GST", sum(found, "TCWithGST")], ["Received", sum(found, "TotalRecdAmt")], ["Pending due", sum(found, "PendDue")], ["Exp lines", exp.length]] as const).map(([label, v]) => (
              <div key={label}><div className="text-xs text-[var(--muted)]">{label}</div><div className="text-base font-semibold">{fmtNum(v)}</div></div>
            ))}
          </div>

          <section className="space-y-2">
            <h2 className="h2">Bookings</h2>
            <BkgTable rows={found} />
          </section>

          <section className="space-y-2">
            <h2 className="h2">Exp entries of these bookings</h2>
            {heads.length > 0 && (
              <div className="card overflow-x-auto">
                <table className="table">
                  <thead><tr><th>Head</th><th>Mode</th><th className="text-right">Lines</th><th className="text-right">NetGross</th></tr></thead>
                  <tbody>
                    {heads.map((h) => (
                      <tr key={`${h.head}|${h.mode}`}>
                        <td>{h.head || "—"}</td><td>{h.mode || "—"}</td><td className="text-right">{h.count}</td>
                        <td className={`text-right ${h.net < 0 ? "font-medium text-red-600" : ""}`}>{fmtNum(h.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <ExpTable rows={exp.slice(0, EXP_LIMIT)} empty="No Exp entry carries these BkgIDs." />
            {exp.length > EXP_LIMIT && <p className="text-xs text-[var(--muted)]">First {EXP_LIMIT} of {exp.length.toLocaleString("en-IN")} lines shown.</p>}
          </section>

          {!full && <div className="card text-sm">Full booking details, history and employee history are shown when {FULL_LIMIT} or fewer bookings match. Type a BkgID, or fill one more box.</div>}
        </>
      )}

      {full && (
        <section className="space-y-2">
          <h2 className="h2">Booking details and history</h2>
          {found.map((r, i) => {
            const { history, events } = trail[i];
            return (
              <details key={String(r.BkgID)} className="card" open={found.length === 1}>
                <summary className="cursor-pointer text-sm font-semibold">{title(r)}</summary>
                <div className="mt-3 space-y-4">
                  <div><Link className="link text-sm" href={`/bookings/${encodeURIComponent(String(r.BkgID))}`}>Open booking page (edit, attached files)</Link></div>
                  <BookingView row={r} />
                  <div className="overflow-x-auto">
                    <h3 className="h2">Events (month by month)</h3>
                    <EventTable groups={events} canEdit={false} />
                  </div>
                  <div className="overflow-x-auto">
                    <h3 className="h2">Changes made to this booking</h3>
                    {history.length === 0 ? <p className="text-sm text-[var(--muted)]">No change has been made to this booking through the system.</p> : (
                      <table className="table">
                        <thead><tr><th>When</th><th>What</th><th>By</th><th>Decision</th><th>Comment</th><th></th></tr></thead>
                        <tbody>
                          {history.map((h) => (
                            <tr key={h.id}>
                              <td className="whitespace-nowrap">{h.createdAt.slice(0, 16).replace("T", " ")}</td>
                              <td className="text-xs">{h.summary}</td>
                              <td>{h.requestedBy}</td>
                              <td>{h.status}{h.decidedBy ? ` by ${h.decidedBy}` : ""}</td>
                              <td>{h.comment ?? ""}</td>
                              <td><Link className="underline" href={`/changes/${h.id}`}>#{h.id}</Link></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </details>
            );
          })}
        </section>
      )}

      {people.length > 0 && (
        <section className="space-y-2">
          <h2 className="h2">Employee history</h2>
          {people.map((p, i) => {
            const rows = periods.filter((e) => (e.emp.split("~")[1] ?? "").toLowerCase() === p.code.toLowerCase()).sort((a, b) => b.changeDateFrom.localeCompare(a.changeDateFrom));
            return (
              <details key={p.code} className="card overflow-x-auto" open={i === 0}>
                <summary className="cursor-pointer text-sm font-semibold">{p.name}~{p.code} <span className="font-normal text-[var(--muted)]">· {p.roles.join(", ")}</span></summary>
                <div className="mt-2">
                  <Link className="link text-sm" href={`/emp/${encodeURIComponent(p.code)}`}>Open employee page</Link>
                  <table className="table mt-1">
                    <thead><tr><th>From</th><th>To</th><th>Reporting head</th><th>Director</th><th>Branch</th><th>Type</th><th>Designation</th><th>RevShare</th><th>ExpShare</th></tr></thead>
                    <tbody>
                      {rows.map((e) => (
                        <tr key={e.id}>
                          <td>{fmtDate(e.changeDateFrom)}</td><td>{e.changeDateTo ? fmtDate(e.changeDateTo) : "current"}</td>
                          <td>{e.reportingHead}</td><td>{e.calc.director}</td><td>{e.branch}</td><td>{e.type}</td><td>{e.designation}</td>
                          <td>{e.revShare ?? ""}</td><td>{e.expShare ?? ""}</td>
                        </tr>
                      ))}
                      {!rows.length && <tr><td colSpan={9} className="text-[var(--muted)]">No Emp record with this code.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </details>
            );
          })}
        </section>
      )}
    </div>
  );
}
