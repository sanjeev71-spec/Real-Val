import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { COMPANY } from "@/lib/company";
import { columnsText, getKhatu, khatuData, listKhatu, parseColumns, type KhatuData } from "@/lib/khatu";
import { KhatuAnnexure, KhatuList } from "@/components/KhatuAnnexure";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function KhatuPage({ searchParams }: { searchParams: Promise<{ cols?: string; case?: string; live?: string }> }) {
  const user = await requireUser(["master", "admin"]);
  const sp = await searchParams;
  const saved = sp.case ? await getKhatu(Number(sp.case)) : null;
  if (sp.case && !saved) notFound();
  const cols = sp.cols !== undefined ? parseColumns(sp.cols) : parseColumns(saved?.columns);
  const colsChanged = !!saved && columnsText(cols) !== columnsText(parseColumns(saved.columns));
  const frozen = !!saved && saved.status === "Final" && sp.live !== "1" && !colsChanged;
  const data: KhatuData | null = frozen ? (saved.snapshot as unknown as KhatuData) : cols.length ? await khatuData(cols) : null;
  const list = data ? null : await listKhatu();
  const canEdit = !saved || saved.status !== "Final" || user.role === "master";
  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="h1">Annexure{saved ? ` · ${saved.caseNo}` : ""}</h1>
          <p className="text-sm text-[var(--muted)]">
            One column per booking: its details from Bkg, and how its SPD was used (from Exp). Separate columns with a comma; join bookings into one column with + (e.g. <code>{`${COMPANY.idPrefix}101, ${COMPANY.idPrefix}102+${COMPANY.idPrefix}103`}</code>).
          </p>
        </div>
        {(data || saved) && <Link className="btn" href="/reports/annexure">All saved annexures</Link>}
      </div>
      <form className="card no-print grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" method="get">
        {saved && <input type="hidden" name="case" value={saved.id} />}
        <label>
          <span className="label">BkgIDs (columns)</span>
          <input className="input" name="cols" defaultValue={columnsText(cols)} placeholder={`${COMPANY.idPrefix}101, ${COMPANY.idPrefix}102+${COMPANY.idPrefix}103, ${COMPANY.idPrefix}104`} />
        </label>
        <button className="btn btn-primary">{saved ? "Update columns" : "Show annexure"}</button>
      </form>
      {frozen && (
        <div className="card no-print border-sky-300 bg-sky-50 text-sm">
          Final: figures are as saved on {saved.updatedAt.toISOString().slice(0, 10)}. <Link className="underline" href={`/reports/annexure?case=${saved.id}&live=1`}>Show today&apos;s live figures</Link>
        </div>
      )}
      {saved && saved.status === "Final" && !frozen && (
        <div className="card no-print border-amber-300 bg-amber-50 text-sm">Showing today&apos;s live figures of a Final annexure. <Link className="underline" href={`/reports/annexure?case=${saved.id}`}>Back to the saved figures</Link></div>
      )}
      {data && data.missing.length > 0 && <div className="card no-print border-red-300 bg-red-50 text-sm">Not found in Bkg: <b>{data.missing.join(", ")}</b></div>}
      {data && (
        <KhatuAnnexure
          key={`${saved?.id ?? ""}|${columnsText(cols)}|${frozen}`}
          data={data}
          columns={columnsText(cols)}
          caseInfo={saved ? { id: saved.id, caseNo: saved.caseNo, status: saved.status, updatedAt: saved.updatedAt.toISOString(), updatedBy: saved.updatedByName } : null}
          savedTitle={saved?.title ?? ""}
          savedState={(saved?.state as Record<string, unknown> | undefined) ?? null}
          canEdit={canEdit}
          isMaster={user.role === "master"}
        />
      )}
      {list && <KhatuList items={list} />}
    </div>
  );
}
