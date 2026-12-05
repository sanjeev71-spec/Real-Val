import { requireUser } from "@/lib/auth";
import { computedBookings, demandRows, expWithCalc, pnlDirectorInfo, todayIso } from "@/lib/data";
import { demandDirectorList } from "@/lib/demandDirector";
import { buildDdDetails } from "@/lib/demandExplain";
import { DemandDirectorView } from "@/components/DemandDirectorView";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function DemandDirectorPage() {
  const user = await requireUser(["master", "admin", "sales"]);
  const sales = user.role === "sales";
  const [rows, info, bookings, exps] = await Promise.all([demandRows(sales ? user.empCode : null, false), pnlDirectorInfo(), computedBookings(), expWithCalc()]);
  const details = buildDdDetails(bookings as unknown as Record<string, unknown>[], exps as unknown as Record<string, unknown>[], new Set(rows.map((r) => r.BkgID.toUpperCase())));
  const t = todayIso();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Demand - Director-wise</h1>
        <p className="text-sm text-[var(--muted)]">
          Tick one or more Directors to see their demand on screen and download it (a file per Director). Live bookings, then Not Live, each with a total, sorted by booking date.
          Cancelled and BBA Done bookings are left out. Click any figure or total to see how it is worked out.
        </p>
      </div>
      <DemandDirectorView directors={demandDirectorList(info, rows, sales)} rows={rows} details={details} asOf={`${t.slice(8, 10)}-${t.slice(5, 7)}-${t.slice(0, 4)}`} />
    </div>
  );
}
