// The Emp download filled the way HR fills it (Action, one Effective Date, the normal columns) and read back by the upload.
import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/dropDowns", () => ({ addDropDowns: async () => {} }));

const person = (id: number, emp: string, head: string, from = "2026-04-01") => ({
  id, emp, reportingHead: head, status: "Active", gender: "Male", branch: "Noida", type: "Sales", revShare: null, expShare: null,
  doj: from, changeDateFrom: from, changeDateTo: null, exitDate: null, company: "RV", designation: "BDE", department: "Sales",
  applicable: "Y", mobile: "9800000000", calc: { director: "Top~1", manMonths: 1, seatCost: 0, daysWorked: 30, key: "" },
});
const people = [person(1, "Top~1", "Top~1"), person(2, "Lead~2", "Top~1"), person(3, "Exec~3", "Lead~2"), person(4, "Mover~4", "Top~1")];

vi.mock("../src/lib/changes", async (orig) => ({
  ...(await orig<typeof import("../src/lib/changes")>()),
  empCtx: async () => ({ rows: people, current: people, names: new Set(people.map((p) => p.emp)) }),
}));

describe("Emp sheet with one Effective Date column", () => {
  it("reads New, Change, Exit and Correct rows filled on the normal columns", async () => {
    const { empWorkbook } = await import("../src/lib/excelExport");
    const { parseCombined } = await import("../src/lib/bulk");
    const { adaptCombinedEmp, checkEmpUpload } = await import("../src/lib/empUpload");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await empWorkbook(people as never)) as never);
    const ws = wb.getWorksheet("Emp")!;
    const head = (ws.getRow(1).values as string[]).slice(1);
    expect(head.slice(0, 4)).toEqual(["Action", "Effective Date", "Reportees Move To", "Emp"]);
    for (const gone of ["Emp Code", "Name", "Effective From", "Exit Date"]) expect(head).not.toContain(gone);
    const set = (row: number, v: Record<string, unknown>) => { for (const [h, x] of Object.entries(v)) ws.getRow(row).getCell(head.indexOf(h) + 1).value = x as ExcelJS.CellValue; };
    const day = (s: string) => new Date(`${s}T00:00:00Z`);
    set(3, { Action: "Exit", "Effective Date": day("2026-11-30"), "Reportees Move To": "Mover~4" });
    set(4, { Action: "Correct", Mobile: "9811111111" });
    set(5, { Action: "Change", "Effective Date": day("2026-12-01"), Designation: "Sales Manager" });
    set(6, { Action: "New", "Effective Date": day("2026-12-05"), Emp: "Joiner~9", ReportingHead: "Top~1" });
    const file = await parseCombined((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const a = await adaptCombinedEmp(file.emp!);
    const r = await checkEmpUpload(a.rows, a.rowNos, a.singleDate);
    expect(r.rows.map((x) => x.errors)).toEqual([{}, {}, {}, {}]);
    expect(r.items.map((i) => i.action)).toEqual(["exit", "correct", "change", "create"]);
    expect(r.items[0].data).toMatchObject({ exitDate: "2026-11-30", reassign: [{ emp: "Exec~3", newHead: "Mover~4" }] });
    expect(r.items[2].data).toMatchObject({ effectiveFrom: "2026-12-01", changes: { designation: "Sales Manager" } });
    expect(r.items[3].data).toMatchObject({ emp: "Joiner~9", doj: "2026-12-05" });
  });

  it("names the Effective Date column when a date is missing", async () => {
    const { adaptCombinedEmp, checkEmpUpload } = await import("../src/lib/empUpload");
    const a = await adaptCombinedEmp([{ Action: "Exit", "Effective Date": "", Emp: "Exec~3", ChangeDateFrom: "2026-04-01" }]);
    const r = await checkEmpUpload(a.rows, a.rowNos, a.singleDate);
    expect(Object.keys(r.rows[0].errors)).toEqual(["Effective Date"]);
  });

  it("is the same sheet in the Emp download and in the Bkg + Exp + Emp file, with every history row", async () => {
    const { empWorkbook, combinedWorkbook } = await import("../src/lib/excelExport");
    const history = [{ ...people[2], id: 9, changeDateFrom: "2026-01-01", changeDateTo: "2026-03-31", reportingHead: "Top~1" }, ...people];
    const read = async (buf: ArrayBuffer | Uint8Array) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as never);
      const out: unknown[] = [];
      wb.getWorksheet("Emp")!.eachRow((r) => out.push((r.values as unknown[]).map((v) => v ?? null)));
      return out;
    };
    const alone = await read(await empWorkbook(history as never));
    const inData = await read(await combinedWorkbook({ bkg: [], exp: [], emp: history as never, remarks: new Map() }));
    expect(alone).toHaveLength(history.length + 1);
    expect(inData).toEqual(alone);
    // Exec~3: the latest row comes above the older one, though it was listed after it
    const sheet = alone as unknown[][];
    const col = (name: string) => (sheet[0] as string[]).indexOf(name);
    const exec = sheet.filter((r) => r[col("Emp")] === "Exec~3").map((r) => (r[col("ChangeDateFrom")] as Date).toISOString().slice(0, 10));
    expect(exec).toEqual(["2026-04-01", "2026-01-01"]);
  });
});
