import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
vi.mock("server-only", () => ({}));
import { slimWorkbook } from "../src/lib/slimUpload";
import { parseCombined } from "../src/lib/bulk";

describe("slim upload file", () => {
  it("keeps the values the upload reads, drops styling, empty rows and other sheets", async () => {
    const wb = new ExcelJS.Workbook();
    const bkg = wb.addWorksheet("Bkg");
    bkg.addRow(["BkgID", "Client", "Date"]);
    for (let i = 0; i < 300; i++) {
      const r = bkg.addRow([`T${i}`, `Client ${i}`, new Date("2026-10-05T00:00:00Z")]);
      r.getCell(3).numFmt = "dd-mm-yyyy";
      for (let c = 1; c <= 3; c++) r.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } };
    }
    bkg.addRow([null, null, null]); // an empty row
    bkg.addRow(["TF", { formula: "1+1", result: 2 } as never, null]);
    wb.addWorksheet("Legend").addRow(["help text"]);
    const exp = wb.addWorksheet("Exp");
    exp.addRow(["DocNo", "Gross"]);
    exp.addRow(["Chq-1", 1200.5]);
    const original = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);

    const slim = await slimWorkbook(original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength) as ArrayBuffer);
    expect(slim.rows).toEqual({ Bkg: 301, Exp: 1 });
    expect(slim.data.length).toBeLessThan(original.length);
    const before = await parseCombined(original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength) as ArrayBuffer);
    const after = await parseCombined(slim.data.buffer.slice(slim.data.byteOffset, slim.data.byteOffset + slim.data.byteLength) as ArrayBuffer);
    expect(after.bkg).toEqual(before.bkg);
    expect(after.exp).toEqual(before.exp);
    expect(after.emp).toBeNull();
    expect(after.bkg![0]).toEqual({ BkgID: "T0", Client: "Client 0", Date: "2026-10-05" });
  });
  it("sends at most the first rows of each sheet and says how many there were", async () => {
    const wb = new ExcelJS.Workbook();
    const exp = wb.addWorksheet("Exp");
    exp.addRow(["DocNo", "Gross"]);
    for (let i = 0; i < 40; i++) exp.addRow([`R${i}`, i + 1]);
    const buf = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const slim = await slimWorkbook(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, 10);
    expect(slim.rows).toEqual({ Exp: 10 });
    expect(slim.found).toEqual({ Exp: 40 });
  });
  it("leaves out rows a filter has hidden", async () => {
    const wb = new ExcelJS.Workbook();
    const exp = wb.addWorksheet("Exp");
    exp.addRow(["DocNo", "Gross"]);
    for (let i = 0; i < 6; i++) { const r = exp.addRow([`R${i}`, i + 1]); if (i !== 2) r.hidden = true; }
    const buf = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    const slim = await slimWorkbook(ab);
    expect(slim.rows).toEqual({ Exp: 1 });
    expect(slim.hidden).toEqual({ Exp: 5 });
    expect((await parseCombined(ab)).exp!.map((r) => r.DocNo)).toEqual(["R2"]); // the server leaves hidden rows out as well
  });
});
