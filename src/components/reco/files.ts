// Spreadsheets are read and written in the browser: the Operations file is larger than the server accepts as an upload.
import type { Cell, Grid, Result } from "@/lib/reco/grid";

export interface FileSheet { name: string; grid: Grid }

function plain(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number") return v;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (o.richText) return o.richText.map((x) => x.text).join("");
    if ("result" in o) return plain(o.result);
    if ("text" in o) return plain(o.text);
    return null;
  }
  return String(v);
}

export async function readSheets(file: File): Promise<FileSheet[]> {
  if (/\.(csv|txt)$/i.test(file.name)) {
    const Papa = (await import("papaparse")).default;
    return [{ name: file.name, grid: Papa.parse<string[]>((await file.text()).replace(/^﻿/, ""), { skipEmptyLines: false }).data }];
  }
  if (!/\.xlsx$|\.xlsm$/i.test(file.name)) throw new Error("Only .xlsx and .csv files can be read. Save a PDF, .xls or .xlsb as .xlsx first.");
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  return wb.worksheets.map((ws) => {
    const grid: Grid = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const out: Cell[] = [];
      row.eachCell({ includeEmpty: false }, (c, i) => (out[i - 1] = plain(c.value)));
      grid[n - 1] = Array.from(out, (x) => x ?? null);
    });
    return { name: ws.name, grid: Array.from(grid, (r) => r ?? []) };
  });
}

export async function downloadResult(result: Result, fileName: string) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const sum = wb.addWorksheet("Summary");
  sum.addRow([result.title]).font = { bold: true, size: 13 };
  sum.addRow([]);
  for (const [k, v] of result.summary) sum.addRow([k, v]).getCell(2).numFmt = "#,##0.##";
  for (const w of result.warnings) sum.addRow([w]);
  sum.getColumn(1).width = 50;
  sum.getColumn(2).width = 26;
  for (const s of result.sheets) {
    const ws = wb.addWorksheet(s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
    const head = ws.addRow(s.head);
    head.font = { bold: true };
    head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D9D9" } }; c.alignment = { wrapText: true, vertical: "middle" }; });
    for (const r of s.rows) ws.addRow(r.map((v, i) => (s.dates?.includes(i) && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : v)));
    s.head.forEach((h, i) => {
      const col = ws.getColumn(i + 1);
      col.width = s.money?.includes(i) ? 16 : s.dates?.includes(i) ? 12 : Math.min(48, Math.max(11, h.length + 2, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? "").length + 1)));
      if (s.money?.includes(i)) col.numFmt = "#,##0.##;-#,##0.##;0";
      if (s.dates?.includes(i)) col.numFmt = "dd-mm-yyyy";
    });
    ws.views = [{ state: "frozen", ySplit: 1 }];
    if (s.head.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.head.length } };
  }
  const url = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
