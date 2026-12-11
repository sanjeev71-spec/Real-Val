// Project Receivables: Live + Not Live bookings of a project / builder.
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { projectReceivables, projectReceivablesWorkbook } from "../src/lib/projectReceivables";

const booking = (over: Record<string, unknown>) => ({ BkgID: "T1", FormStatus: "Live", Project: "P", Builder: "B", CoRev: 100, PendDue: 0, BillOS: 0, ...over });
const rows = [
  booking({}),
  booking({ BkgID: "T2", FormStatus: "Not Live", PendDue: 40, BillOS: -5 }),
  booking({ BkgID: "T3", FormStatus: "Cancel", CoRev: 999 }),
  booking({ BkgID: "T4", Project: "Q", Builder: "C", CoRev: 7, FutDue: "#VALUE!" }),
];

describe("Project Receivables", () => {
  it("counts Live and Not Live only, and bookings having an amount", () => {
    const r = projectReceivables(rows, { project: "P" });
    expect([r.rows.length, r.live, r.notLive]).toEqual([2, 1, 1]);
    const line = (f: string) => r.lines.find((l) => l.field === f);
    expect(line("CoRev")).toMatchObject({ count: 2, amount: 200 });
    expect(line("PendDue")).toMatchObject({ count: 1, amount: 40 });
    expect(line("BillOS")).toMatchObject({ count: 1, amount: -5 });
    expect(r.options).toEqual({ projects: ["P", "Q"], builders: ["B", "C"] });
  });

  it("filters by builder, and writes the two sheets", async () => {
    const r = projectReceivables(rows, { builder: "C" });
    expect(r.lines[0]).toMatchObject({ count: 1, amount: 7 });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await projectReceivablesWorkbook(r, { builder: "C" }, "2026-01-01")).buffer as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Bookings"]);
    expect(wb.getWorksheet("Summary")!.getCell("C6").value).toMatchObject({ result: 7 });
  });
});
