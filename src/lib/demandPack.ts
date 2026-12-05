// Director-wise Demand file: one sheet per Director, Live bookings then Not Live bookings, each with a total row.
import ExcelJS from "exceljs";
import type { DemandRow } from "./calc/demand";
import { serialToIso } from "./calc/excel";
import { DD_COLS, DD_NOTE, DD_LABEL_COL, DD_RIGHT_FROM, ddTotals, directorDemand, nameOf } from "./demandDirector";

/** Indian grouping (1,01,13,600); zero shows as "-". */
const INR = '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0';
const DASH = '"-"';
const HEAD = "FFA6A6A6", SECTION = "FFD9D9D9", LIVE_TOTAL = "FFACB9CA", NOT_LIVE_TOTAL = "FFD9C3B8";

const fill = (c: ExcelJS.Cell, argb: string) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb } });
const fmtNum = (c: ExcelJS.Cell, kind?: string) => {
  if (kind === "date") { c.numFmt = "dd-mm-yyyy"; return; }
  if (kind === "int") { c.numFmt = "0"; return; }
  c.numFmt = typeof c.value === "number" && Math.round(c.value) === 0 ? DASH : INR;
};
const cellValue = (kind: string, v: string | number | null) =>
  kind === "date" ? (v === null ? null : new Date(`${serialToIso(v as number)}T00:00:00Z`)) : v;

function addSheet(wb: ExcelJS.Workbook, director: string, rows: DemandRow[], asOf: string) {
  const name = nameOf(director);
  const ws = wb.addWorksheet(name.slice(0, 31).replace(/[\\/?*[\]:]/g, "_") || "Director");
  const n = DD_COLS.length;
  const t = ws.getCell(1, 1);
  t.value = `Demand - ${name} - as on ${asOf}`;
  t.font = { bold: true, size: 13 };
  ws.getCell(2, 1).value = DD_NOTE;
  ws.getCell(2, 1).font = { italic: true, size: 9, color: { argb: "FF595959" } };
  const hr = ws.getRow(4);
  DD_COLS.forEach((c, i) => {
    const cell = hr.getCell(i + 1);
    cell.value = c.h;
    cell.font = { bold: true };
    cell.alignment = { vertical: "top", wrapText: true, horizontal: i >= DD_RIGHT_FROM ? "right" : "left" };
    fill(cell, HEAD);
  });
  hr.height = 48;
  const border: Partial<ExcelJS.Borders> = { bottom: { style: "thin", color: { argb: "FFBFBFBF" } } };
  const section = (label: string, list: DemandRow[], totalLabel: string, totalFill: string) => {
    const s = ws.addRow([label]);
    s.font = { bold: true, size: 12 };
    for (let i = 1; i <= n; i++) fill(s.getCell(i), SECTION);
    for (const r of list) {
      const row = ws.addRow(DD_COLS.map((c) => cellValue(c.kind, c.v(r))));
      DD_COLS.forEach((c, i) => { const cell = row.getCell(i + 1); cell.border = border; if (i >= DD_RIGHT_FROM) fmtNum(cell, c.kind); });
    }
    const tt = ddTotals(list);
    const tot = ws.addRow(DD_COLS.map((c, i) => (i === DD_LABEL_COL ? `${totalLabel} (${list.length})` : c.sum ? tt[c.k] : null)));
    tot.font = { bold: true, size: 12 };
    DD_COLS.forEach((c, i) => { const cell = tot.getCell(i + 1); fill(cell, totalFill); if (c.sum) fmtNum(cell); });
  };
  const { live, notLive } = directorDemand(director, rows);
  section("LIVE BOOKINGS", live, "Live Total", LIVE_TOTAL);
  ws.addRow([]);
  section("NOT LIVE BOOKINGS", notLive, "Not Live Total", NOT_LIVE_TOTAL);
  DD_COLS.forEach((c, i) => (ws.getColumn(i + 1).width = c.w));
  ws.views = [{ state: "frozen", ySplit: 4 }];
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
}

/** One Director's demand file (director as Name~Code). */
export async function buildDirectorDemand(director: string, rows: DemandRow[], asOf: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  addSheet(wb, director, rows, asOf);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
