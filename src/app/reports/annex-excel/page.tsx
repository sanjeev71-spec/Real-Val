import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { computedBookings } from "@/lib/data";
import { Pager } from "@/components/Pager";
import { AnnexPicker } from "@/components/AnnexPicker";
import { BKG_TEXT_FIELDS, activeBkgFilters, filterBkg, sortBkgByDate } from "@/lib/bkgFilter";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function AnnexExcelPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(["master", "admin"]);
  const q = await searchParams;
  const size = [50, 100, 250].includes(Number(q.size)) ? Number(q.size) : 100;
  const all = await computedBookings();
  const get = (k: string) => q[k];
  const shown = sortBkgByDate(filterBkg(all, get), "desc");
  const statuses = [...new Set(all.map((r) => String(r.FormStatus ?? "").trim()).filter(Boolean))].sort();
  const active = activeBkgFilters(get);
  const pages = Math.max(1, Math.ceil(shown.length / size));
  const page = Math.min(pages, Math.max(1, Number(q.page) || 1));
  const params = Object.fromEntries(active);
  const s = (v: unknown) => String(v ?? "");
  const rows = shown.slice((page - 1) * size, page * size).map((r) => ({
    id: s(r.BkgID), date: fmtDate(r.BkgLoginDate), status: s(r.FormStatus).trim(), director: s(r.Director).split("~")[0],
    builder: s(r.Builder), project: s(r.Project), client: s(r.Client), unit: s(r.UnitNo),
  }));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Annex Excel</h1>
        <p className="text-sm text-[var(--muted)]">
          Search, tick the bookings, then download. Mark two or more as Club to add them into one column. {shown.length.toLocaleString("en-IN")} of {all.length.toLocaleString("en-IN")} bookings shown.
          Ticks stay when you search again, so bookings from different searches can go into one file.
          Click a BkgID to open and correct it in a pop-up window; save, close that window, then download.
        </p>
      </div>

      <form method="get" className="card flex flex-wrap items-end gap-3 py-3">
        {BKG_TEXT_FIELDS.map(([k, label]) => (
          <div key={k} className="min-w-[9rem] flex-1">
            <label className="label" htmlFor={`s-${k}`}>{label}</label>
            <input id={`s-${k}`} name={k} className="input" placeholder="contains…" defaultValue={q[k] ?? ""} />
          </div>
        ))}
        <div className="min-w-[9rem] flex-1">
          <label className="label" htmlFor="s-status">FormStatus</label>
          <select id="s-status" name="status" className="input" defaultValue={q.status ?? ""}>
            <option value="">All</option>{statuses.map((x) => <option key={x}>{x}</option>)}
          </select>
        </div>
        <input type="hidden" name="size" value={size} />
        <button className="btn btn-primary">Search</button>
        {active.length > 0 && <Link className="btn" href="/reports/annex-excel">Clear search</Link>}
      </form>

      <AnnexPicker rows={rows} />
      <Pager base="/reports/annex-excel" params={params} page={page} pages={pages} total={shown.length} size={size} />
    </div>
  );
}
