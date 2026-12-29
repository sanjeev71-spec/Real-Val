import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { previewRestore } from "@/lib/changes";
import { RestoreDocNos } from "@/components/RestoreDocNos";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function RestoreDocNoPage() {
  await requireUser(["master"]);
  const rows = await previewRestore(await getDb());
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1 !mb-0">Restore old Doc Nos</h1>
        <Link className="btn ml-auto" href="/exp">Back to Exp</Link>
      </div>
      <p className="text-sm text-[var(--muted)]">Entries renumbered by an earlier merge, with the DocNo each had before it (from the change log). They stay in the document they were merged into; only the DocNo goes back. Merges made by file upload are not listed: the log does not hold their old numbers.</p>
      <RestoreDocNos rows={rows.map((r) => ({ ...r, payDate: fmtDate(r.payDate) }))} />
    </div>
  );
}
