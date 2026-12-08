import { ResultView } from "@/components/reco/ResultView";
import { requireUser } from "@/lib/auth";
import { computedBookings, expWithCalc, todayIso } from "@/lib/data";
import { SOLD_STATUSES } from "@/lib/fields";
import { isoDate, text } from "@/lib/reco/grid";
import { comparePeriods, defaultPeriods } from "@/lib/reco/period";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GROUPS = ["Director", "Emp", "Project", "Builder", "Branch", "SourceOfLead", "PropertyType"];

export default async function PeriodComparePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(["master", "admin"]);
  const q = await searchParams;
  const def = defaultPeriods(todayIso());
  const day = (v: string | undefined, d: string) => isoDate(v) || d;
  const a = { from: day(q.aFrom, def.a.from), to: day(q.aTo, def.a.to) };
  const b = { from: day(q.bFrom, def.b.from), to: day(q.bTo, def.b.to) };
  const by = GROUPS.includes(q.by ?? "") ? q.by! : "Director";
  const [bk, exps] = await Promise.all([computedBookings(), expWithCalc()]);
  const n = (v: unknown) => Number(v) || 0;
  const result = comparePeriods(
    bk.map((r) => ({ date: r.BkgLoginDate, status: text(r.FormStatus), group: by === "Director" || by === "Emp" ? text(r[by]).split("~")[0] : text(r[by]), area: n(r.Area), value: n(r.TotalCostAmt), coRev: n(r.CoRev) })),
    exps.map((e) => ({ date: e.ValueDate, head: text(e.Head), type: text(e.ExpType), signed: n(e.SignedGross) })),
    a, b, by, SOLD_STATUSES,
  );
  const date = (name: string, label: string, v: string) => (
    <div><label className="label" htmlFor={name}>{label}</label><input id={name} name={name} type="date" className="input" defaultValue={v} /></div>
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Period comparison</h1>
        <p className="text-sm text-[var(--muted)]">Two periods side by side: bookings, area, value and CoRev, Exp by head, and a 12-month trend. It opens with this financial year to date against the same dates last year.</p>
      </div>
      <form method="get" className="card flex flex-wrap items-end gap-3 py-3">
        {date("aFrom", "Period A from", a.from)}{date("aTo", "to", a.to)}
        {date("bFrom", "Period B from", b.from)}{date("bTo", "to", b.to)}
        <div><label className="label" htmlFor="by">Group by</label><select id="by" name="by" className="input" defaultValue={by}>{GROUPS.map((g) => <option key={g}>{g}</option>)}</select></div>
        <button className="btn btn-primary">Compare</button>
      </form>
      <ResultView key={JSON.stringify([a, b, by])} result={result} fileName="Period-comparison" />
    </div>
  );
}
