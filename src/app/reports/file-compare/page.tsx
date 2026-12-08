import { FileCompare } from "@/components/reco/FileCompare";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function FileComparePage() {
  await requireUser(["master", "admin"]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Compare two files</h1>
        <p className="text-sm text-[var(--muted)]">An old and a new version of a sheet (a Bkg or Exp download, a price list, any table): what was added, removed and changed. The files stay on this computer.</p>
      </div>
      <FileCompare />
    </div>
  );
}
