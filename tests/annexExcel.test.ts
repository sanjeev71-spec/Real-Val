// Annex Excel: one sheet per booking, or one column adding several bookings.
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { annexFiles, annexWorkbook, asShown, usageOf } from "../src/lib/annexExcel";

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
// the particulars cell may carry a lighter figure in brackets after the label
const label = (v: ExcelJS.CellValue) => String(v && typeof v === "object" && "richText" in v ? v.richText[0].text : v);
const values = (ws: ExcelJS.Worksheet) => {
  const out: Record<string, unknown> = {};
  ws.eachRow((r) => { out[label(r.getCell(1).value)] = r.getCell(2).value; });
  return out;
};

describe("Annex Excel", () => {
  it("one booking: one sheet, Director's name only, nil costing rows left out", async () => {
    const wb = await load(await annexWorkbook([booking({})]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["A Client"]);
    const ws = wb.worksheets[0];
    expect(ws.getCell("A1").value).toBe("T1  |  A Client  |  B  |  P  |  Director: Some One");
    expect(ws.getCell("A1").font).toMatchObject({ size: 12, bold: true, italic: true, color: { argb: "FF000000" } });
    const v = values(ws);
    expect(v["Basic price (BSP)"]).toBe(1000);
    expect("Add: PLC" in v).toBe(false);
    expect("Corrected CommBilled" in v).toBe(false);
    expect(v["Broker amount"]).toBe(0);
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
    expect((wb.worksheets[0].getCell("B2").value as ExcelJS.CellRichTextValue).richText.map((p) => p.text).join("")).toBe("Area : 400 sq ft");
    expect(v["Total cost amount"]).toBe(700000);
    expect(v["Basic price (BSP)"]).toBe(1750);
    expect(v["Received %"]).toBeCloseTo(650000 / 700000);
    expect(v["Company revenue (CoRev)"]).toBe(260000);
    expect(v["Pending due"]).toBe(500);
    expect("Company slab" in v).toBe(false);
  });

  it("some clubbed: the club is one sheet / one file, the others stay on their own", async () => {
    const rows = [booking({}), booking({ BkgID: "T2" }), booking({ BkgID: "T3", Client: "Other" })];
    const wb = await load(await annexWorkbook(rows, ["T1", "T2"]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Index", "Clubbed", "Other"]);
    const index = wb.getWorksheet("Index")!;
    expect(index.getCell("B2").value).toBe("T1 + T2");
    expect(index.getCell("I4").value).toBe(150000); // CoRev total, nothing counted twice
    const files = await annexFiles(rows, ["T1", "T2"]);
    expect(files.map((f) => f.name)).toEqual(["A Client~P~T1 + T2.xlsx", "Other~P~T3.xlsx"]);
    expect(values((await load(files[0].data)).worksheets[0])["Company revenue (CoRev)"]).toBe(100000);
  });

  it("BuilderDep and OverRecd are shown as positive amounts, dues left as they are", () => {
    expect(asShown({ BuilderDep: -500, OverRecd: -200, PendDue: 0, FutDue: 900 })).toEqual({ BuilderDep: 500, OverRecd: 200, PendDue: 0, FutDue: 900 });
  });

  it("usage starts from TotRecd and lists only the heads not already counted in it", async () => {
    const line = (head: string, mode: string, rp: string, gross: number) => ({ head, mode, rp, gross });
    const __exp = [line("Recd From Client", "ICICI", "Receipt", 900), line("Builder Deposit", "ICICI", "Payment", 500), line("Brokerage Recd", "Billing", "Payment", 40),
      line("Outside Broker", "ICICI", "Payment", 300), line("Client Discount", "Chq", "Payment", 100), line("Outside Broker", "Cash", "Receipt", 50), line("Form Revised", "ICICI", "Receipt", 20)];
    expect(usageOf(__exp)).toEqual([{ head: "Client Discount", used: 100 }, { head: "Form Revised", used: -20 }, { head: "Outside Broker", used: 250 }]);
    const ws = (await load(await annexWorkbook([booking({ TotRecd: 1000, __exp })]))).worksheets[0];
    expect(values(ws)["Balance in hand"]).toBe(1000 - 330);
  });

  it("figures in brackets: amount beside a rate, per sq ft beside an amount", async () => {
    const ws = (await load(await annexWorkbook([booking({})]))).worksheets[0];
    const beside: Record<string, string> = {};
    ws.eachRow((r) => { const v = r.getCell(1).value; if (v && typeof v === "object" && "richText" in v) beside[v.richText[0].text] = v.richText[1].text.trim(); });
    expect(beside["Basic price (BSP)"]).toBe("(₹1,00,000)");
    expect(beside["Total cost amount"]).toBe("(₹1,000 / sq ft)");
    const cost = [...Array(ws.rowCount)].map((_, i) => ws.getCell(i + 1, 1).value).find((v) => label(v) === "Total cost amount") as ExcelJS.CellRichTextValue;
    expect(cost.richText.map((p) => p.text.trim())).toEqual(["Total cost amount", "(₹1,000 / sq ft)", "(₹1,000 × 100 sq ft)"]);
  });

  it("no slab rows: each slab is in brackets beside its revenue", async () => {
    const ws = (await load(await annexWorkbook([booking({ CSlab: "10% of BSP", CSlabType: "", DSlab: 17000, DSlabType: "LPHS", DirectorRevenue: 17000 })]))).worksheets[0];
    const shown: Record<string, string[]> = {};
    ws.eachRow((r) => { const v = r.getCell(1).value; if (v && typeof v === "object" && "richText" in v) shown[v.richText[0].text] = v.richText.slice(1).map((x) => x.text.trim()); });
    expect("Director slab" in values(ws)).toBe(false);
    expect(shown["Company revenue (CoRev)"]).toEqual(["(₹500 / sq ft)", "(10% of BSP)"]);
    expect(shown["Director revenue"]).toEqual(["(₹170 / sq ft)", "(₹17,000 LPHS)"]);
  });

  it("two columns, each wide enough for its figures", async () => {
    const ws = (await load(await annexWorkbook([booking({ TotalCostAmt: 123456789 })]))).worksheets[0];
    expect(ws.columnCount).toBe(2);
    expect(ws.getColumn(2).width!).toBeGreaterThanOrEqual("₹12,34,56,789".length * 1.3);
  });

  it("a club of one is not a club", async () => {
    const files = await annexFiles([booking({})], ["T1"]);
    expect(files.map((f) => f.name)).toEqual(["A Client~P~T1.xlsx"]);
  });
});
