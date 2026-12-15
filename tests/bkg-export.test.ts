// The Bkg Excel download colours its headings: light green = typed by hand (read by the upload), light grey = derived.
import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

vi.mock("server-only", () => ({}));

describe("Bkg download heading colours", () => {
  it("green for every input column, grey for every derived column, plus a Legend sheet", async () => {
    const { bkgWorkbook } = await import("../src/lib/excelExport");
    const { BKG_COLUMNS, BKG_INPUT_KEYS } = await import("../src/lib/fields");
    const { FILL_COLOUR, CALC_COLOUR } = await import("../src/lib/expLayout");
    const buf = await bkgWorkbook([{ BkgID: "X1", BkgLoginDate: "2026-11-01", Client: "Test" }]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const hdr = wb.getWorksheet("Bkg")!.getRow(1);
    const names = (hdr.values as unknown[]).slice(1).map(String);
    // every column once (in the download order), each in the right colour
    const SHOWN = BKG_COLUMNS.filter((c) => !/^[CDA]SlabType$/.test(c)); // the SlabType columns are not downloaded
    expect([...names].sort()).toEqual([...SHOWN].sort());
    const wrong: string[] = [];
    SHOWN.forEach((c) => {
      const cell = hdr.getCell(names.indexOf(c) + 1);
      const fill = (cell.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;
      const want = BKG_INPUT_KEYS.includes(c) ? FILL_COLOUR : CALC_COLOUR;
      if (fill !== want) wrong.push(`${c}: ${fill}`);
    });
    expect(wrong).toEqual([]);
    // download order: Project and Builder just before Client, SourceOfLead and PropertyType just before RC/RA
    expect(names.slice(names.indexOf("Client") - 2, names.indexOf("Client") + 1)).toEqual(["Project", "Builder", "Client"]);
    expect(names.slice(names.indexOf("RC/RA") - 2, names.indexOf("RC/RA") + 1)).toEqual(["SourceOfLead", "PropertyType", "RC/RA"]);
    expect(BKG_INPUT_KEYS.length).toBeGreaterThan(40);
    expect(BKG_COLUMNS.length - BKG_INPUT_KEYS.length).toBeGreaterThan(40);
    expect(wb.getWorksheet("Legend")).toBeTruthy();
  });
});
