// Prepares the Data file for upload: only the values of the Bkg, Exp and Emp sheets are kept (rows with something in them, and not the rows
// that a filter has hidden - filter the sheet to the rows to upload and the rest stay behind),
// and only the first `limit` such rows of each sheet, because the upload reads no more than that in one go.
// Formatting, colours, drop-downs, notes and the Legend / Lists sheets are not needed by the upload, which reads values by column heading.
// Runs in the browser (and in tests), so the 4.5 MB hosting limit on what is sent is not a problem for a file that is only large because of its formatting.
import ExcelJS from "exceljs";

const SHEETS: [string, string[]][] = [["Bkg", ["bkg", "bookings", "bkg data"]], ["Exp", ["exp", "exp data"]], ["Emp", ["emp", "employee data"]]];

function plain(v: ExcelJS.CellValue): string | number | boolean | Date | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v instanceof Date) return v;
  const o = v as { result?: unknown; richText?: { text: string }[]; text?: unknown; error?: string };
  if (o.richText) return o.richText.map((x) => x.text).join("");
  if ("result" in o) return plain(o.result as ExcelJS.CellValue);
  if (o.error) return null;
  if (o.text !== undefined) return String(o.text);
  return null;
}

export const UPLOAD_ROWS = 500;
/** rows = rows sent, found = visible rows with something in them, hidden = rows left out because a filter hides them */
export interface Slim { data: Uint8Array; rows: Record<string, number>; found: Record<string, number>; hidden: Record<string, number> }

export async function slimWorkbook(buf: ArrayBuffer, limit = UPLOAD_ROWS): Promise<Slim> {
  const src = new ExcelJS.Workbook();
  await src.xlsx.load(buf);
  const out = new ExcelJS.Workbook();
  const rows: Record<string, number> = {}, found: Record<string, number> = {}, hidden: Record<string, number> = {};
  for (const [name, aliases] of SHEETS) {
    const ws = src.worksheets.find((w) => aliases.includes(w.name.trim().toLowerCase()));
    if (!ws) continue;
    const target = out.addWorksheet(name);
    let width = 0;
    ws.getRow(1).eachCell({ includeEmpty: false }, (_, i) => (width = Math.max(width, i)));
    let kept = 0, seen = 0, skipped = 0;
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const values: ExcelJS.CellValue[] = [];
      let any = false;
      for (let i = 1; i <= width; i++) {
        const v = plain(row.getCell(i).value);
        if (v !== null && !(typeof v === "string" && v.trim() === "")) any = true;
        values.push(v);
      }
      if (n === 1) { target.addRow(values); return; }
      if (!any) return;
      if (row.hidden) { skipped++; return; }
      seen++;
      if (kept >= limit) return;
      const added = target.addRow(values);
      values.forEach((v, i) => { if (v instanceof Date) added.getCell(i + 1).numFmt = "dd-mm-yyyy"; });
      kept++;
    });
    rows[name] = kept;
    found[name] = seen;
    hidden[name] = skipped;
  }
  if (!out.worksheets.length) throw new Error("The file has no sheet named Bkg, Exp or Emp.");
  return { data: new Uint8Array((await out.xlsx.writeBuffer()) as ArrayBuffer), rows, found, hidden };
}
