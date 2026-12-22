import { HrSync } from "@/components/HrSync";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function HrSyncPage() {
  await requireUser(["master"]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">HR sync</h1>
        <p className="text-sm text-[var(--muted)]">
          Choose HR&apos;s employee file (Excel). Its <b>Master Data</b> sheet is used when there is one; otherwise the sheet whose headings look like an employee list.
          Columns are matched by meaning (Emp Code / Employee Code / Emp ID, DOJ / Date of Joining, Reporting Head code or name, ...); the list of columns read is shown after you choose the file.
          Rows are compared with Emp by employee code.
          Nothing changes until you tick lines and press Approve. A discarded line stays hidden until HR changes that value again.
          RevShare, ExpShare, seat cost and remarks are never taken from HR&apos;s file, even when it has those columns. In a file laid out like our Emp sheet (a row per period), only each employee&apos;s latest period is compared, its period end is read from DOExit/Change, and a change carries that period&apos;s start as its effective date.
        </p>
      </div>
      <HrSync />
    </div>
  );
}
