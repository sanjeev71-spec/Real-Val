import { requireUser } from "@/lib/auth";
import { AllUpload } from "@/components/AllUpload";
import { dataFileName } from "@/lib/excelExport";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function AllFilePage() {
  const isMaster = (await requireUser(["master", "admin"])).role === "master";
  return (
    <div className="space-y-4">
      <h1 className="h1">Bkg + Exp + Emp in one file ({dataFileName().replace(/ d{4}-d{2}-d{2}$/, "")})</h1>
      <div className="card space-y-2 text-sm">
        <p>
          <b>Download:</b> one Excel file with three sheets, <b>Bkg</b>, <b>Exp</b> and <b>Emp</b>, with the same heading colours as the single downloads
          (green = typed by hand and read on upload, grey = built in and ignored on upload).{!isMaster && " Uploading the file back is done by Master."}
        </p>
        <form method="get" action="/api/export/all" className="flex flex-wrap items-end gap-3">
          <div><label className="label" htmlFor="bf">Bkg from BkgMonth (blank = all)</label><input id="bf" name="bf" type="date" className="input" /></div>
          <div><label className="label" htmlFor="ef">Exp from PayDate (blank = all)</label><input id="ef" name="ef" type="date" className="input" /></div>
          <div><label className="label" htmlFor="et">Exp to PayDate (blank = all)</label><input id="et" name="et" type="date" className="input" /></div>
          <button className="btn btn-primary">Download {dataFileName()}.xlsx</button>
        </form>
        <p className="text-xs text-[var(--muted)]">The full file is large (about 6 MB) and takes up to a minute to build. If the download does not complete, narrow the dates to get a smaller file. Emp holds personal data: the file is for Master and Admin only.</p>
        {isMaster && <>
        <p>
          <b>Upload:</b> upload the same file back. In each sheet a row with an existing BkgID / DocNo / Emp is a
          correction, blank cells keep the stored value, <code>[clear]</code> empties a field, and a new Bkg or Exp row has a blank BkgID or DocNo.
          Nothing is saved unless every row of every sheet you tick passes, and nothing is ever deleted. Changes are applied in the order <b>Emp, Bkg, Exp</b>, each logged as its own change.
        </p>
        <p>
          <b>Size:</b> each sheet reads up to 500 rows per upload and the file must stay under 4.4 MB, so <b>delete the rows you did not change</b> before uploading (keep the header row).
          A sheet with no rows is skipped.</p>
        <p>
          <b>Bkg sheet - CancelDate and RACloseDate</b> (green, after FormStatus): the month a cancellation / RA close counts in (Monthly movement). The site fills them when a booking is
          cancelled or its RA closes; type another date to move it. A blank cell changes nothing. A CancelDate on a booking that is not cancelled is an error, unless the same row sets FormStatus to Cancel.
        </p>
        <p>
          <b>Emp sheet:</b> it has the Emp download columns plus typed <b>Action</b>, <b>Effective Date</b> and <b>Reportees Move To</b> (green).
          A row is applied only when its <b>Action</b> is filled (New, Change, Correct, Exit or Rejoin; one row per employee, up to 300); rows with a blank Action are reference only.
          Put the Action on the employee&apos;s latest row, type the Effective Date and edit only the cells that change (cells still holding the stored value are ignored). Effective Date is the joining, change, last working or rejoining date, as the Action says. To add an employee, add a row at the bottom with Action New, Emp as Name~Code, ReportingHead and the Effective Date. If a file adds new employees and also uses them in Bkg or Exp rows, upload the Emp sheet first (tick only Emp), then the rest.
        </p>
        </>}
      </div>
      {isMaster && <AllUpload />}
    </div>
  );
}
