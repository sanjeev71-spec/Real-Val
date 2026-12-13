// "Project Receivables": the receivable figures of the Live + Not Live bookings of a project / builder, as number of bookings and amount.
// The figures are the calculated Bkg columns, so they agree with the Bkg download.
import ExcelJS from "exceljs";

type Row = Record<string, unknown>;

export const PR_FIELDS = ["CoRev", "CoRevRA", "TotRecd", "PendDue", "FutDue", "BillGSTTDS", "RecdAgtBill", "BillOS"] as const;
const TEXT = ["BkgID", "FormStatus", "Builder", "Project", "Client", "UnitNo", "Director"];
const STATUSES = ["live", "not live", "matured"];
const NUM = "#,##0;-#,##0;0";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const text = (v: unknown) => String(v ?? "").trim();
const same = (a: unknown, b: string) => text(a).toLowerCase() === b.toLowerCase();

export interface PrFilter { project?: string; builder?: string }

export function projectReceivables(all: Row[], filter: PrFilter = {}) {
  const sold = all.filter((r) => STATUSES.includes(text(r.FormStatus).toLowerCase()) && (!same(r.FormStatus, "matured") || Math.abs(num(r.BillOS)) >= 0.5));
  const project = text(filter.project), builder = text(filter.builder);
  const rows = sold.filter((r) => (!project || same(r.Project, project)) && (!builder || same(r.Builder, builder)));
  const names = (field: string) => [...new Set(sold.map((r) => text(r[field])).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return {
    rows,
    live: rows.filter((r) => same(r.FormStatus, "Live")).length,
    notLive: rows.filter((r) => same(r.FormStatus, "Not Live")).length,
    // No of Bookings = bookings having a non-zero amount in that row
    lines: PR_FIELDS.map((field) => ({
      field,
      count: rows.filter((r) => num(r[field]) !== 0).length,
      amount: rows.reduce((a, r) => a + num(r[field]), 0),
    })),
    options: { projects: names("Project"), builders: names("Builder") },
  };
}

export type PrResult = ReturnType<typeof projectReceivables>;

/** Summary sheet (formulas on the second sheet) + the bookings behind it. */
export async function projectReceivablesWorkbook(r: PrResult, filter: PrFilter, asOn: string): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const s = wb.addWorksheet("Summary", { pageSetup: { paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 } });
  const d = wb.addWorksheet("Bookings", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  const grey = (row: ExcelJS.Row) => {
    row.font = { bold: true };
    row.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D9D9" } }; });
  };

  d.addRow([...TEXT, ...PR_FIELDS]);
  for (const b of r.rows) d.addRow([...TEXT.map((c) => (c === "Director" ? text(b[c]).split("~")[0] : text(b[c]))), ...PR_FIELDS.map((f) => num(b[f]))]);
  const last = Math.max(2, r.rows.length + 1);
  [12, 11, 18, 24, 28, 12, 22, ...PR_FIELDS.map(() => 14)].forEach((w, i) => { d.getColumn(i + 1).width = w; });
  PR_FIELDS.forEach((_, i) => { d.getColumn(TEXT.length + 1 + i).numFmt = NUM; });
  d.autoFilter = { from: { row: 1, column: 1 }, to: { row: last, column: TEXT.length + PR_FIELDS.length } };
  grey(d.getRow(1));

  s.addRow(["Project Receivables - Live + Not Live bookings"]).font = { bold: true, size: 13 };
  s.addRow([`Project: ${text(filter.project) || "All"} | Builder: ${text(filter.builder) || "All"}`]).font = { bold: true };
  s.addRow([`Total bookings: ${r.rows.length} (Live ${r.live}, Not Live ${r.notLive}). As on ${asOn}.`]).font = { italic: true, size: 9 };
  s.addRow([]);
  const head = s.addRow(["Particulars", "No of Bookings", "Amount"]);
  r.lines.forEach((line, i) => {
    const col = d.getColumn(TEXT.length + 1 + i).letter;
    const range = `Bookings!${col}2:${col}${last}`;
    s.addRow([line.field, { formula: `COUNTIF(${range},">0")+COUNTIF(${range},"<0")`, result: line.count }, { formula: `SUM(${range})`, result: line.amount }]);
  });
  grey(head);
  const thin = { style: "thin" as const };
  for (let row = head.number; row <= head.number + r.lines.length; row++) {
    for (let c = 1; c <= 3; c++) s.getRow(row).getCell(c).border = { top: thin, bottom: thin, left: thin, right: thin };
  }
  s.addRow(["No of Bookings = bookings having a non-zero amount in that row."]).font = { italic: true, size: 9 };
  [22, 18, 20].forEach((w, i) => { s.getColumn(i + 1).width = w; });
  s.getColumn(2).numFmt = NUM;
  s.getColumn(3).numFmt = NUM;
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}
