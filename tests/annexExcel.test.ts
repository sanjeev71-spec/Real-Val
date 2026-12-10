// Annex Excel: one sheet per booking, or one column adding several bookings.
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { annexFiles, annexWorkbook, asShown } from "../src/lib/annexExcel";

const booking = (over: Record<string, unknown>) => ({
  BkgID: "T1", Client: "A Client", Builder: "B", Project: "P", UnitNo: "1", Director: "Some One~E01", CalcBasis: "TC",
  Area: 100, BSPPSF: 1000, NetBSPPSF: 1000, TotalCostPSF: 1000, TotalCostAmt: 100000, PLCPSF: 0,
  TotalRecdAmt: 50000, "Recd%": 0.5, CSlab: 500, CSlabType: "PSF", CoRev: 50000, PendDue: 100, FutDue: 0, OverRecd: 0, ...over,
});

const load = async (buf: Uint8Array) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf.buffer as ArrayBuffer);
  return wb;
};
const values = (ws: ExcelJS.Worksheet) => {
  const out: Record<string, unknown> = {};
  ws.eachRow((r) => { out[String(r.getCell(1).value)] = r.getCell(2).value; });
  return out;
};

describe("Annex Excel", () => {
  it("one booking: one sheet, Director's name only, nil costing rows left out", async () => {
    const wb = await load(await annexWorkbook([booking({})]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["A Client"]);
    const ws = wb.worksheets[0];
    expect(ws.getCell("A1").value).toBe("T1~A Client~B~P~1");
    const v = values(ws);
    expect(v.Director).toBe("Some One");
    expect(v.BSPPSF).toBe(1000);
    expect("PLCPSF" in v).toBe(false);
    expect("Corrected CommBilled" in v).toBe(true);
  });

  it("several bookings: Index plus a sheet each, repeated client names numbered", async () => {
    const wb = await load(await annexWorkbook([booking({}), booking({ BkgID: "T2" })]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Index", "A Client", "A Client 2"]);
  });

  it("clubbed: amounts added, rates averaged by area, Recd% worked out again", async () => {
    const second = booking({ BkgID: "T2", Area: 300, BSPPSF: 2000, NetBSPPSF: 2000, TotalCostPSF: 2000, TotalCostAmt: 600000, TotalRecdAmt: 600000, CSlab: 700, CoRev: 210000, PendDue: 400 });
    const wb = await load(await annexWorkbook([booking({}), second], ["T1", "T2"]));
    expect(wb.worksheets).toHaveLength(1);
    const v = values(wb.worksheets[0]);
    expect(v.Area).toBe(400);
    expect(v.TotalCostAmt).toBe(700000);
    expect(v.BSPPSF).toBe(1750);
    expect(v["Recd%"]).toBeCloseTo(650000 / 700000);
    expect(v.CoRev).toBe(260000);
    expect(v.PendDue).toBe(500);
    expect(v.CSlab).toBe("500 / 700");
    expect(v.CSlabType).toBe("PSF");
  });

  it("some clubbed: the club is one sheet / one file, the others stay on their own", async () => {
    const rows = [booking({}), booking({ BkgID: "T2" }), booking({ BkgID: "T3", Client: "Other" })];
    const wb = await load(await annexWorkbook(rows, ["T1", "T2"]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Index", "Clubbed", "Other"]);
    const index = wb.getWorksheet("Index")!;
    expect(index.getCell("B2").value).toBe("T1 + T2");
    expect(index.getCell("I4").value).toBe(150000); // CoRev total, nothing counted twice
    const files = await annexFiles(rows, ["T1", "T2"]);
    expect(files.map((f) => f.name)).toEqual(["Clubbed 2 bookings T1 + T2.xlsx", "T3 Other.xlsx"]);
    expect(values((await load(files[0].data)).worksheets[0]).CoRev).toBe(100000);
  });

  it("BuilderDep and OverRecd are shown as positive amounts, dues left as they are", () => {
    expect(asShown({ BuilderDep: -500, OverRecd: -200, PendDue: 0, FutDue: 900 })).toEqual({ BuilderDep: 500, OverRecd: 200, PendDue: 0, FutDue: 900 });
  });

  it("a club of one is not a club", async () => {
    const files = await annexFiles([booking({})], ["T1"]);
    expect(files.map((f) => f.name)).toEqual(["T1 A Client.xlsx"]);
  });
});
