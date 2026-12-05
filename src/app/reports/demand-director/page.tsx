import { requireUser } from "@/lib/auth";
import { demandRows, pnlDirectorInfo, todayIso } from "@/lib/data";
import { demandDirectorList } from "@/lib/demandDirector";
import { DemandDirectorView } from "@/components/DemandDirectorView";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function DemandDirectorPage() {
  const user = await requireUser(["master", "admin", "sales"]);
  const sales = user.role === "sales";
  const [rows, info] = await Promise.all([demandRows(sales ? user.empCode : null, false), pnlDirectorInfo()]);
  const t = todayIso();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Demand - Director-wise</h1>
        <p className="text-sm text-[var(--muted)]">
          Tick one or more Directors to see their demand on screen and download it (a file per Director). Live bookings, then Not Live, each with a total, sorted by booking date.
          Cancelled and BBA Done bookings are left out.
        </p>
      </div>
      <DemandDirectorView directors={demandDirectorList(info, rows, sales)} rows={rows} asOf={`${t.slice(8, 10)}-${t.slice(5, 7)}-${t.slice(0, 4)}`} />
    </div>
  );
}
