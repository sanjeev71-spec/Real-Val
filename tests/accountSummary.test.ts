import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { accountSummary } from "../src/lib/accountSummary";
import { accountSummaryWorkbook } from "../src/lib/accountSummaryExcel";

const e = (valueDate: string | null, mode: string, head: string, rp: string, gross: number) => ({ payDate: "2024-01-01", valueDate, mode, head, rp, gross });
const entries = [
  e("2023-12-31", "SPD", "Recd From Client", "Receipt", 1000),
  e("2023-12-31", "SPD", "Comm Paid", "Payment", 100),
  e("2024-01-01", "spd", "recd from client", "Receipt", 500),
  e("2024-02-01", "SPD", "Rent", "Payment", 50),
  e("2024-02-01", "New Bank", "Odd Head", "Payment", 70),
  e("2024-12-01", "SPD", "Rent", "Payment", 999),
  e(null, "SPD", "Rent", "Payment", 7),
  e("2024-02-01", "SPD", "Rent", "", 5),
];
const listed = { modes: ["SPD", "NOC"], heads: ["Recd From Client", "Rent"] };

describe("Account summary", () => {
  it("with dates: entries before From make the opening balance, later than To are left out", () => {
    const r = accountSummary(entries, { from: "2024-01-01", to: "2024-11-30" }, listed);
    expect(r.modes).toEqual(["SPD", "NOC", "New Bank"]);
    expect(r.opening).toEqual([900, 0, 0]);
    expect(r.receipt).toEqual([500, 0, 0]);
    expect(r.payment).toEqual([50, 0, 70]);
    expect(r.closing).toEqual([1350, 0, -70]);
    expect(r.heads).toEqual([
      { head: "Recd From Client", amounts: [500, 0, 0] },
      { head: "Rent", amounts: [-50, 0, 0] },
      { head: "Odd Head", amounts: [0, 0, -70] },
    ]);
    expect(r.total).toEqual([450, 0, -70]);
    expect([r.noSide, r.undated]).toEqual([1, 1]);
  });

  it("blank dates: everything, no opening balance", () => {
    const r = accountSummary(entries, {}, listed);
    expect(r.opening).toEqual([0, 0, 0]);
    expect(r.closing[0]).toBe(1000 - 100 + 500 - 50 - 999 - 7);
    expect(r.undated).toBe(0);
  });

  it("only the chosen modes, with their own heads and left-out counts", () => {
    const r = accountSummary(entries, { from: "2024-01-01", modes: ["new bank"] }, listed);
    expect(r.modes).toEqual(["New Bank"]);
    expect(r.payment).toEqual([70]);
    expect(r.heads.map((h) => h.head)).toEqual(["Recd From Client", "Rent", "Odd Head"]);
    expect([r.noSide, r.undated]).toEqual([0, 0]);
  });

  it("downloads with the same figures", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await accountSummaryWorkbook(accountSummary(entries, { from: "2024-01-01" }, listed))).buffer as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect(ws.getCell("A4").value).toBe("Op. Balance");
    expect(ws.getCell("B4").value).toBe(900);
  });
});
