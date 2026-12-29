import ExcelJS from "exceljs";
import { periodText, type AccountSummary } from "./accountSummary";
import { COMPANY } from "./company";

const NUM = "#,##0;(#,##0);-";

export async function accountSummaryWorkbook(r: AccountSummary): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Mode Wise Summary", {
    views: [{ state: "frozen", xSplit: 1, ySplit: 3 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.addRow([`${COMPANY.key === "trpl" ? "TRPL" : "RealV"} - Mode Wise Summary`]).font = { bold: true, size: 13 };
  ws.addRow([`${periodText(r)} (by ${r.basis === "pay" ? "PayDate" : "ValueDate"}). Receipts plain, payments in brackets; Gross.`]).font = { italic: true, size: 9 };
  const edge: Partial<ExcelJS.Borders> = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
  const add = (label: string, values: (string | number)[], o: { bold?: boolean; fill?: string } = {}) => {
    const row = ws.addRow([label, ...values]);
    for (let c = 1; c <= r.modes.length + 1; c++) {
      const cell = row.getCell(c);
      cell.border = edge;
      cell.numFmt = NUM;
      if (o.bold) cell.font = { bold: true };
      if (o.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: o.fill } };
    }
    return row;
  };
  add("Mode", r.modes, { bold: true, fill: "FFD9D9D9" }).alignment = { horizontal: "center" };
  add("Op. Balance", r.opening);
  add("Receipt", r.receipt);
  add("Payment", r.payment);
  add("Cl. Balance", r.closing, { bold: true });
  ws.addRow([]);
  add("Account Head", r.modes.map(() => ""), { bold: true, fill: "FFD9D9D9" });
  for (const h of r.heads) add(h.head, h.amounts);
  add("Total", r.total, { bold: true, fill: "FFD9D9D9" });
  // columns as wide as their longest figure, so that none shows as ####
  ws.columns.forEach((col, i) => {
    let wide = i === 0 ? 18 : 10;
    col.eachCell!((c, row) => {
      if (row < 3) return;
      wide = Math.max(wide, (typeof c.value === "number" ? Math.round(Math.abs(c.value)).toLocaleString("en-US").length + 4 : String(c.value ?? "").length + 3));
    });
    col.width = wide;
  });
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}
