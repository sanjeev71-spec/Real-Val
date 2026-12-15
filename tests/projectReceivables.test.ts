// Project Receivables: Live + Not Live bookings of a project / builder.
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { projectReceivables, projectReceivablesWorkbook } from "../src/lib/projectReceivables";
import { choose, listFor, startChoice } from "../src/lib/prChoices";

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

  it("splits OverRecd by RA%, and shows FormRevised and the SPD breakup", async () => {
    const r = projectReceivables([
      booking({ OverRecd: 30, "RA%": 0.5, SPD: 100, RecdFromClient: 70, FormRevised: 30, CSlab: 5000 }),
      booking({ BkgID: "T2", OverRecd: 11, "RA%": 0 }),
    ]);
    expect(r.lines.filter((l) => l.field === "OverRecd").map((l) => [l.count, l.amount])).toEqual([[1, 30], [1, 11]]);
    expect(r.lines.map((l) => l.field).indexOf("FormRevised")).toBe(r.lines.map((l) => l.field).indexOf("TotRecd") - 1);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await projectReceivablesWorkbook(r, {}, "2026-01-01")).buffer as ArrayBuffer);
    const d = wb.getWorksheet("Bookings")!;
    const header = (d.getRow(1).values as string[]).slice(1);
    const first = (f: string) => d.getRow(2).getCell(header.indexOf(f) + 1).value;
    expect(header.slice(header.indexOf("Area"), header.indexOf("CoRev"))).toEqual(
      ["Area", "NetBSPPSF", "TotalChargesPSF", "TotalCostAmt", "SPD-FormRevised", "SPD-RecdFromClient", "ChqAmt", "Recd%", "CSlab"]);
    expect([first("SPD-FormRevised"), first("SPD-RecdFromClient"), first("CSlab")]).toEqual([30, 70, 5000]);
    expect(header[header.indexOf("FutDue") + 1]).toBe("OverRecd");
  });

  it("links the Project and Builder lists", () => {
    const pairs = [{ project: "P1", builder: "B1" }, { project: "P2", builder: "B1" }, { project: "P3", builder: "B2" }, { project: "P3", builder: "B3" }];
    const none = startChoice(pairs, "", "");
    const byBuilder = choose(pairs, none, "builder", "B1");
    expect([listFor(pairs, byBuilder, "project"), byBuilder.project]).toEqual([["P1", "P2"], ""]);
    // one builder only: filled in, and the project list stays open to change
    const byProject = choose(pairs, none, "project", "P1");
    expect([byProject.builder, listFor(pairs, byProject, "builder"), listFor(pairs, byProject, "project")]).toEqual(["B1", ["B1"], ["P1", "P2", "P3"]]);
    // more than one builder: listed, none picked
    const two = choose(pairs, byProject, "project", "P3");
    expect([two.builder, listFor(pairs, two, "builder")]).toEqual(["", ["B2", "B3"]]);
    // a builder with one project fills the project in
    expect(choose(pairs, none, "builder", "B2")).toEqual({ project: "P3", builder: "B2", auto: "project" });
    // a project that does not fit the chosen builder replaces it
    expect(choose(pairs, byBuilder, "project", "P3").builder).toBe("");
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
