import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { computedBookings, employeesWithCalc, expWithCalc } from "@/lib/data";
import { bkgHistory } from "@/lib/bkgHistory";
import { eventGroups, syncBookingEventsQuietly } from "@/lib/bookingEvents";
import { REVIEW_FIELDS, reviewBookings, reviewExp, reviewPeople, reviewQuery } from "@/lib/bookingReview";
import { BkgTable } from "@/components/BkgTable";
import { BookingView } from "@/components/BookingView";
import { EventTable } from "@/components/EventTable";
import { ExpTable } from "@/components/ExpTable";
import { MergeBar } from "@/components/MergeBar";
import { PopupArea } from "@/components/PopupArea";
import { bkgFileCounts } from "@/lib/expExtras";
import { Clip } from "@/components/Clip";
import { fmtDate, fmtNum } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FULL_LIMIT = 50; // one collapsible block per booking up to this many; more than that only lists them

const title = (r: Record<string, unknown>) => [r.BkgID, r.Client, r.Builder, r.Project, r.UnitNo].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ~ ");

function Part({ name, open, children }: { name: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details className="rounded-md border border-[var(--line)] px-3 py-2" open={open}>
      <summary className="cursor-pointer text-sm font-semibold">{name}</summary>
      <div className="mt-2 space-y-3">{children}</div>
    </details>
  );
}

export default async function BookingReview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser(["master", "admin"]);
  // several FormStatus boxes can be ticked: they arrive as a list
  const { q, searched } = reviewQuery(await searchParams);
  const ticked = new Set((q.status ?? "").toLowerCase().split("|").filter(Boolean));
  const all = await computedBookings();
  const found = searched ? reviewBookings(all, (k) => q[k]) : [];
  // nothing found: say if the ticked FormStatus is what hides it
  const hidden = searched && !found.length && ticked.size ? reviewBookings(all, (k) => (k === "status" ? "" : q[k])).length : 0;
  const full = found.length > 0 && found.length <= FULL_LIMIT;
  const exp = full ? reviewExp(await expWithCalc(), found) : [];
  // Emp history follows the Emp page: not for Admin
  const periods = full && user.role === "master" ? await employeesWithCalc() : [];
  if (full) await syncBookingEventsQuietly();
  const files = full ? await bkgFileCounts() : new Map<string, number>();
  const trail = full
    ? await Promise.all(found.map(async (r) => ({ history: await bkgHistory(String(r.BkgID)), events: await eventGroups({ bkgId: String(r.BkgID) }) })))
    : [];
  // Director is "Name~Code": suggest and match the name
  const suggest = (k: string) => [...new Set(all.map((r) => String(r[k] ?? "").split(k === "Director" ? "~" : "\u0000")[0].trim()).filter(Boolean))].sort();
  const statuses = [...new Map(suggest("FormStatus").map((s) => [s.toLowerCase(), s])).values()];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Booking review</h1>
        <p className="text-sm text-[var(--muted)]">Fill any one box or a combination, then open a booking with its arrow to see its details, Exp entries, employees and history.</p>
      </div>

      {/* the key makes the boxes follow the address after Clear or Back */}
      <form key={new URLSearchParams(q).toString()} method="get" className="card flex flex-wrap items-end gap-3 py-3">
        {REVIEW_FIELDS.map(([k, label]) => (
          <div key={k} className="min-w-[10rem] flex-1">
            <label className="label" htmlFor={`r-${k}`}>{label}</label>
            <input id={`r-${k}`} name={k} className="input" placeholder="contains…" defaultValue={q[k] ?? ""} list={k === "BkgID" || k === "UnitNo" ? undefined : `dl-${k}`} />
          </div>
        ))}
        {["Client", "Project", "Builder", "Director"].map((k) => (
          <datalist key={k} id={`dl-${k}`}>{suggest(k).map((v) => <option key={v} value={v} />)}</datalist>
        ))}
        <fieldset className="flex w-full flex-wrap items-center gap-x-5 gap-y-1">
          <legend className="label">FormStatus (tick one or more)</legend>
          {statuses.map((s) => (
            <label key={s} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="status" value={s} defaultChecked={ticked.has(s.toLowerCase())} /> {s}
            </label>
          ))}
        </fieldset>
        <input type="hidden" name="st" value="1" />
        <button className="btn btn-primary">Show</button>
        {searched && <Link className="btn" href="/reports/booking-review">Clear</Link>}
      </form>

      {searched && found.length === 0 && <div className="card text-sm">No booking matches.{hidden > 0 && ` ${hidden.toLocaleString("en-IN")} with another FormStatus: tick it (or untick all) to see.`}</div>}

      {found.length > FULL_LIMIT && (
        <>
          <div className="card border-amber-300 bg-amber-50 text-sm">{found.length.toLocaleString("en-IN")} bookings match. Fill one more box (or type BkgIDs) to bring it to {FULL_LIMIT} or fewer and see their details.</div>
          <PopupArea><BkgTable rows={found.slice(0, 200)} /></PopupArea>
        </>
      )}

      {full && (
        <PopupArea>
        <section className="space-y-2">
          <p className="text-xs text-[var(--muted)]">Links below open in a pop-up window. Save there and close it: this page then shows the change. To merge Exp entries, tick them and use the bar at the bottom.</p>
          {found.map((r, i) => {
            const { history, events } = trail[i];
            const lines = reviewExp(exp, [r]);
            return (
              <details key={String(r.BkgID)} className="card" open={found.length === 1}>
                <summary className="cursor-pointer text-sm font-semibold">
                  <Clip n={files.get(String(r.BkgID).toUpperCase())} />{title(r)} <span className="font-normal text-[var(--muted)]">· {String(r.FormStatus ?? "")} · {lines.length} Exp line{lines.length === 1 ? "" : "s"}</span>
                </summary>
                <div className="mt-3 space-y-2">
                  <div className="flex flex-wrap gap-4 text-sm">
                    <Link className="btn btn-primary" href={`/bookings/${encodeURIComponent(String(r.BkgID))}/edit`}>Edit this booking</Link>
                    <Link className="link self-center" href={`/bookings/${encodeURIComponent(String(r.BkgID))}`}>Open booking page (attached files)</Link>
                  </div>
                  <Part name="Booking details">
                    <BookingView row={r} />
                  </Part>
                  <Part name={`Exp entries (${lines.length})`} open>
                    <div className="max-h-[28rem] overflow-auto">
                      <ExpTable rows={lines} selectable empty="No Exp entry carries this BkgID." />
                    </div>
                  </Part>
                  {user.role === "master" && (
                    <Part name="Employees" open>
                      {reviewPeople([r]).map((person, n) => {
                        const rows = periods.filter((e) => (e.emp.split("~")[1] ?? "").toLowerCase() === person.code.toLowerCase()).sort((a, b) => b.changeDateFrom.localeCompare(a.changeDateFrom));
                        return (
                          <details key={person.code} className="overflow-x-auto" open={n === 0}>
                            <summary className="cursor-pointer text-sm">{person.name}~{person.code} <span className="text-[var(--muted)]">· {person.roles.join(", ")}</span></summary>
                            <Link className="link text-sm" href={`/emp/${encodeURIComponent(person.code)}`}>Open employee page</Link>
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
                          </details>
                        );
                      })}
                    </Part>
                  )}
                  <Part name="History">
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
                  </Part>
                </div>
              </details>
            );
          })}
        </section>
        </PopupArea>
      )}
      {/* a new search starts with nothing selected */}
      {full && <MergeBar key={new URLSearchParams(q).toString()} />}
    </div>
  );
}
