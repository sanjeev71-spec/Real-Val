// "Project Receivables": the receivable figures of the Live + Not Live bookings of a project / builder, as number of bookings and amount.
// The figures are the calculated Bkg columns, so they agree with the Bkg download.
import ExcelJS from "exceljs";

type Row = Record<string, unknown>;

/** The rows of the summary, in order. OverRecd is split by whether the booking has an RA% or not. */
export const PR_LINES: { label: string; field: string; ra?: "with" | "nil" }[] = [
  ...["CoRev", "CoRevRA", "FormRevised", "TotRecd", "PendDue", "FutDue"].map((field) => ({ label: field, field })),
  { label: "OverRecd (bookings with RA%)", field: "OverRecd", ra: "with" },
  { label: "OverRecd (rest, RA% nil)", field: "OverRecd", ra: "nil" },
  ...["BillGSTTDS", "RecdAgtBill", "BillOS"].map((field) => ({ label: field, field })),
];

/** Figure columns of the Bookings sheet, after the text columns. SPD is broken into its Form Revised and Recd From Client parts. */
export const PR_DETAIL = [
  "Area", "NetBSPPSF", "TotalChargesPSF", "TotalCostAmt", "SPD-FormRevised", "SPD-RecdFromClient", "ChqAmt", "Recd%", "CSlab",
  "CoRev", "RA%", "CoRevRA", "FormRevised", "TotRecd", "PendDue", "FutDue", "OverRecd", "BillGSTTDS", "RecdAgtBill", "BillOS",
];
const PERCENT = new Set(["Recd%", "RA%"]);
const TEXT = ["BkgID", "FormStatus", "Builder", "Project", "Client", "UnitNo", "Director"];
const STATUSES = ["live", "not live", "matured"];
const NUM = "#,##0;-#,##0;0";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
// OverRecd is shown as a positive amount, whether the rows hold it as negative (as calculated) or already turned round
const figure = (b: Row, f: string) => (f === "OverRecd" ? Math.abs(num(b[f])) : num(b[f]));
const detailValue = (b: Row, f: string): number | string => {
  if (f === "SPD-FormRevised") return num(b.SPD) - num(b.RecdFromClient);
  if (f === "SPD-RecdFromClient") return num(b.RecdFromClient);
  if (f === "CSlab") return typeof b.CSlab === "number" ? b.CSlab : String(b.CSlab ?? "");
  return figure(b, f);
};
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
    lines: PR_LINES.map((line) => {
      const of = line.ra ? rows.filter((r) => (num(r["RA%"]) > 0) === (line.ra === "with")) : rows;
      return { ...line, count: of.filter((r) => figure(r, line.field) !== 0).length, amount: of.reduce((a, r) => a + figure(r, line.field), 0) };
    }),
    options: { projects: names("Project"), builders: names("Builder") },
    // which project goes with which builder, for the linked search boxes
    pairs: [...new Map(sold.map((r) => ({ project: text(r.Project), builder: text(r.Builder) })).map((p) => [`${p.project}\n${p.builder}`, p])).values()],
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

  d.addRow([...TEXT, ...PR_DETAIL]);
  for (const b of r.rows) d.addRow([...TEXT.map((c) => (c === "Director" ? text(b[c]).split("~")[0] : text(b[c]))), ...PR_DETAIL.map((f) => detailValue(b, f))]);
  const last = Math.max(2, r.rows.length + 1);
  const columnOf = (f: string) => d.getColumn(TEXT.length + 1 + PR_DETAIL.indexOf(f));
  [12, 11, 18, 24, 28, 12, 22, ...PR_DETAIL.map(() => 15)].forEach((w, i) => { d.getColumn(i + 1).width = w; });
  PR_DETAIL.forEach((f) => { columnOf(f).numFmt = PERCENT.has(f) ? "0.00%" : NUM; });
  d.autoFilter = { from: { row: 1, column: 1 }, to: { row: last, column: TEXT.length + PR_DETAIL.length } };
  grey(d.getRow(1));

  s.addRow(["Project Receivables - Live + Not Live bookings"]).font = { bold: true, size: 13 };
  s.addRow([`Project: ${text(filter.project) || "All"} | Builder: ${text(filter.builder) || "All"}`]).font = { bold: true };
  s.addRow([`Total bookings: ${r.rows.length} (Live ${r.live}, Not Live ${r.notLive}). As on ${asOn}.`]).font = { italic: true, size: 9 };
  s.addRow([]);
  const head = s.addRow(["Particulars", "No of Bookings", "Amount"]);
  const rangeOf = (f: string) => `Bookings!${columnOf(f).letter}2:${columnOf(f).letter}${last}`;
  r.lines.forEach((line) => {
    const range = rangeOf(line.field);
    const ra = line.ra ? `,${rangeOf("RA%")},"${line.ra === "with" ? ">0" : "<=0"}"` : "";
    const count = ra ? `COUNTIFS(${range},">0"${ra})+COUNTIFS(${range},"<0"${ra})` : `COUNTIF(${range},">0")+COUNTIF(${range},"<0")`;
    const amount = ra ? `SUMIFS(${range}${ra})` : `SUM(${range})`;
    s.addRow([line.label, { formula: count, result: line.count }, { formula: amount, result: line.amount }]);
  });
  grey(head);
  const thin = { style: "thin" as const };
  for (let row = head.number; row <= head.number + r.lines.length; row++) {
    for (let c = 1; c <= 3; c++) s.getRow(row).getCell(c).border = { top: thin, bottom: thin, left: thin, right: thin };
  }
  s.addRow(["No of Bookings = bookings having a non-zero amount in that row."]).font = { italic: true, size: 9 };
  [32, 18, 20].forEach((w, i) => { s.getColumn(i + 1).width = w; });
  s.getColumn(2).numFmt = NUM;
  s.getColumn(3).numFmt = NUM;
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}
