// Director-wise Demand file: one sheet per Director, Live bookings then Not Live bookings, each with a total row.
import ExcelJS from "exceljs";
import type { DemandRow } from "./calc/demand";
import { serialToIso } from "./calc/excel";

/** Indian grouping (1,01,13,600); zero shows as "-". */
const INR = '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0';
const DASH = '"-"';
const GREY = "FFD9D9D9", HEAD = "FFA6A6A6", LIVE_TOTAL = "FFACB9CA", NOT_LIVE_TOTAL = "FFD9C3B8";

/** 1st demand incl. GST = what is still due on it + the cheques already received against it (cost missing: just the cheques). */
export const firstDemandGST = (r: DemandRow) => r.FirstNetDemandGST + r.ChqAmt;

const COLS: { h: string; w: number; v: (r: DemandRow) => string | number | Date | null; sum?: boolean; kind?: "date" | "int" }[] = [
  { h: "Director", w: 16, v: (r) => r.Director },
  { h: "BrokerName", w: 22, v: (r) => r.BrokerName },
  { h: "Client", w: 38, v: (r) => r.Client },
  { h: "BkgLoginDate", w: 14, v: (r) => (r.BkgLoginDate === null ? null : new Date(`${serialToIso(r.BkgLoginDate)}T00:00:00Z`)), kind: "date" },
  { h: "Area", w: 9, v: (r) => Math.round(r.Area), sum: true },
  { h: "Cost + GST (Adjusted)", w: 15, v: (r) => Math.round(r.EffTCWithGST), sum: true },
  { h: "1st Demand Amt (40%)", w: 15, v: (r) => Math.round(firstDemandGST(r)), sum: true },
  { h: "ChqAmt Recd", w: 13, v: (r) => Math.round(r.ChqAmt), sum: true },
  { h: "1st Net Demand Including GST", w: 15, v: (r) => Math.round(r.FirstNetDemandGST), sum: true },
  { h: "Delay Days (1st Demand)", w: 13, v: (r) => r.DelayDays, kind: "int" },
];

const fill = (c: ExcelJS.Cell, argb: string) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb } });
const fmtNum = (c: ExcelJS.Cell, kind?: string) => {
  if (kind === "date") { c.numFmt = "dd-mm-yyyy"; return; }
  if (kind === "int") { c.numFmt = "0"; return; }
  c.numFmt = typeof c.value === "number" && Math.round(c.value) === 0 ? DASH : INR;
};

function addSheet(wb: ExcelJS.Workbook, director: string, rows: DemandRow[], asOf: string) {
  const ws = wb.addWorksheet(director.slice(0, 31).replace(/[\\/?*[\]:]/g, "_") || "Director");
  const n = COLS.length;
  const t = ws.getCell(1, 1);
  t.value = `Demand - ${director} - as on ${asOf}`;
  t.font = { bold: true, size: 13 };
  ws.getCell(2, 1).value = "1st demand falls 45 days after the booking. 1st Demand Amt = 1st Net Demand Including GST + ChqAmt Recd. Cancelled bookings are not listed.";
  ws.getCell(2, 1).font = { italic: true, size: 9, color: { argb: "FF595959" } };
  const hr = ws.getRow(4);
  COLS.forEach((c, i) => {
    const cell = hr.getCell(i + 1);
    cell.value = c.h;
    cell.font = { bold: true };
    cell.alignment = { vertical: "top", wrapText: true, horizontal: i >= 3 ? "right" : "left" };
    fill(cell, i === 0 ? GREY : HEAD);
  });
  hr.height = 62;
  const border: Partial<ExcelJS.Borders> = { bottom: { style: "thin", color: { argb: "FFBFBFBF" } }, right: { style: "thin", color: { argb: "FFBFBFBF" } } };
  const section = (label: string, list: DemandRow[], totalLabel: string, totalFill: string) => {
    const s = ws.addRow([label]);
    s.font = { bold: true, size: 12 };
    for (let i = 1; i <= n; i++) { fill(s.getCell(i), GREY); s.getCell(i).border = border; }
    for (const r of list) {
      const row = ws.addRow(COLS.map((c) => c.v(r)));
      COLS.forEach((c, i) => { const cell = row.getCell(i + 1); fill(cell, GREY); cell.border = border; if (i >= 3) fmtNum(cell, c.kind); });
    }
    const tot = ws.addRow(COLS.map((c, i) => (i === 2 ? totalLabel : c.sum ? list.reduce((s, r) => s + (c.v(r) as number), 0) : null)));
    tot.font = { bold: true, size: 12 };
    COLS.forEach((c, i) => { const cell = tot.getCell(i + 1); fill(cell, totalFill); if (c.sum) fmtNum(cell); });
  };
  const byDate = (a: DemandRow, b: DemandRow) => (a.BkgLoginDate ?? 0) - (b.BkgLoginDate ?? 0) || a.Client.localeCompare(b.Client);
  const live = rows.filter((r) => r.FormStatus.trim().toLowerCase() === "live").sort(byDate);
  const notLive = rows.filter((r) => r.FormStatus.trim().toLowerCase() === "not live").sort(byDate);
  section("LIVE BOOKINGS", live, "Live Total", LIVE_TOTAL);
  ws.addRow([]);
  section("NOT LIVE BOOKINGS", notLive, "Not Live Total", NOT_LIVE_TOTAL);
  COLS.forEach((c, i) => (ws.getColumn(i + 1).width = c.w));
  ws.views = [{ state: "frozen", ySplit: 4 }];
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
}

/** Directors (name only) that have Live or Not Live bookings, sorted. */
export const demandDirectors = (rows: DemandRow[]) =>
  [...new Set(rows.filter((r) => r.status !== "cancelled" && r.Director).map((r) => r.Director))].sort((a, b) => a.localeCompare(b));

/** One Director's demand file. */
export async function buildDirectorDemand(director: string, rows: DemandRow[], asOf: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  addSheet(wb, director, rows.filter((r) => r.Director === director && r.status !== "cancelled"), asOf);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
