import { describe, expect, it } from "vitest";
import { compareGrids } from "@/lib/reco/compare";
import { amount, isoDate, type Result } from "@/lib/reco/grid";
import { parseOps, reconcileOps } from "@/lib/reco/ops";
import { parseStatement, reconcile, type ExpLine } from "@/lib/reco/statement";

const exp = (o: Partial<ExpLine>): ExpLine => ({ doc: "D", payDate: "2026-10-01", valueDate: "2026-10-01", head: "H", mode: "Yes", narration: "", rp: "Payment", gross: 0, gst: 0, tds: 0, ref: "", bkgId: "", client: "", emp: "", ...o });
const sheet = (r: Result, name: string) => r.sheets.find((s) => s.name === name)!.rows;

describe("cells", () => {
  it("reads amounts and Indian dates", () => {
    expect(amount(" 1,551,609.45 ")).toBe(1551609.45);
    expect(amount(" -   ")).toBe(0);
    expect(amount("(500)")).toBe(-500);
    expect(isoDate("05-12-2026")).toBe("2026-12-05");
    expect(isoDate("1-Apr-23")).toBe("2023-04-01");
    expect(isoDate("31-02-2026")).toBe("");
    expect(isoDate("Total")).toBe("");
  });
});

describe("statement reconciliation", () => {
  const grid = [
    ["YES BANK DAILY UPDATE"],
    ["Sr,No", "Date ", "Chq /RTGS", "Opening Balance", "Inflow ", "outflow ", "Status", "Closing Balance"],
    [1, "01-10-2026", "RTGS", 1000, " -   ", "47,500", "Karan", 0],
    [2, "02-10-2026", "NEFT", 0, "100000", "", "Anadi", 0],
    [3, "03-10-2026", "NEFT", 0, "", "300", "Charges", 0],
    [4, "04-10-2026", "NEFT", 0, "", "999", "Unknown", 0],
  ];
  const parsed = parseStatement(grid, { debitIsIn: false, amountIs: "either" });

  it("reads inflow / outflow columns", () => {
    expect(parsed.headerRow).toBe(2);
    expect(parsed.lines.map((l) => l.value)).toEqual([-47500, 100000, -300, -999]);
  });

  it("matches net of TDS, a later date, split lines, and lists what is left", () => {
    const r = reconcile(parsed.lines, [
      exp({ doc: "A", gross: 50000, tds: 2500 }),
      exp({ doc: "B", rp: "Receipt", gross: 100000, payDate: "2026-10-04", valueDate: "2026-10-04" }),
      exp({ doc: "C1", gross: 100, payDate: "2026-10-03", valueDate: "2026-10-03" }),
      exp({ doc: "C2", gross: 200, payDate: "2026-10-03", valueDate: "2026-10-03" }),
      exp({ doc: "E", gross: 12345, payDate: "2026-10-02", valueDate: "2026-10-02" }),
    ], { days: 5, title: "t" });
    expect(sheet(r, "Matched")).toHaveLength(3);
    expect(sheet(r, "In statement not in Exp").map((x) => x[4])).toEqual([-999]);
    expect(sheet(r, "In Exp not in statement").map((x) => x[0])).toEqual(["E"]);
  });

  it("does not match a receipt with a payment", () => {
    const r = reconcile(parsed.lines.slice(1, 2), [exp({ doc: "P", rp: "Payment", gross: 100000, payDate: "2026-10-02" })], { days: 5, title: "t" });
    expect(sheet(r, "Matched")).toHaveLength(0);
  });

  it("treats Debit as money in for a Tally bank book", () => {
    const g = [["Date", "Particulars", "Debit", "Credit"], ["18-04-2023", "Cash", 100, ""]];
    expect(parseStatement(g, { debitIsIn: true, amountIs: "either" }).lines[0].value).toBe(100);
    expect(parseStatement(g, { debitIsIn: false, amountIs: "either" }).lines[0].value).toBe(-100);
  });
});

describe("Operations file", () => {
  const file = parseOps(
    [["Booking Trpl Id", "Booking Status", "Client Name", "Project Name", "Builder Name", "Total Amount Received"],
      ["TRPL-1", "Live", "A", "P", "B", 300], ["TRPL-2", "Live", "C", "P", "B", 500], ["TRPL-3", "Live", "D", "P", "B", 50]],
    [["Booking Trpl Id", "Payment Tran No", "Bank Name", "Payment Date", "Amount Received"],
      ["TRPL-1", "111111", "x", "2026-01-01", 300], ["TRPL-2", "222222", "x", "2026-01-01", 200], ["TRPL-2", "333333", "x", "2026-01-02", 300]],
  );
  const bkg = (bkgId: string, erp: string) => ({ bkgId, erp, client: "", project: "P", builder: "B", unit: "", director: "", status: "Live" });
  const rec = (doc: string, bkgId: string, amt: number, no: string) => ({ doc, bkgId, mode: "Chq", rp: "Receipt", amount: amt, no, chqDate: "2026-01-01", payDate: "2026-01-01" });

  it("accepts equal totals and reports only the missing cheque of the others", () => {
    const r = reconcileOps(file, { bookings: [bkg("TRPL1", "TRPL-1"), bkg("TRPL2", "TRPL-2")], receipts: [rec("R1", "TRPL1", 300, "999"), rec("R2", "TRPL2", 200, "222222")] });
    expect(sheet(r, "Totals agree")).toHaveLength(1);
    expect(sheet(r, "Bookings not matching")).toHaveLength(1);
    expect(sheet(r, "Cheque differences").map((x) => [x[3], x[12]])).toEqual([["Missing in live", -300]]);
    expect(sheet(r, "Not in live Bkg").map((x) => x[0])).toEqual(["TRPL-3"]);
  });
});

describe("file compare", () => {
  it("lists added, removed and changed, ignoring formatting", () => {
    const r = compareGrids(
      [["ID", "Amt", "Date"], ["a", "1,000", "05-12-2026"], ["b", 5, ""], ["c", 1, ""]],
      [["ID", "Amt", "Date"], ["a", 1000, "2026-12-05"], ["b", 7, ""], ["d", 1, ""]],
      ["ID"],
    );
    expect(sheet(r, "Changed")).toEqual([["B", "Amt", 5, 7, 2]]);
    expect(sheet(r, "Added")).toHaveLength(1);
    expect(sheet(r, "Removed")).toHaveLength(1);
  });
});
