import { describe, expect, it } from "vitest";
import { pdfStatement } from "@/lib/reco/pdf";
import { billKey, billOf, parseStatement, reconcile, type ExpLine } from "@/lib/reco/statement";

const line = (doc: string, gross: number, gst: number, billNo = ""): ExpLine => ({
  doc, payDate: "2026-10-16", valueDate: "2026-10-16", head: "Brokerage Recd", mode: "Billing", narration: "", rp: "Receipt",
  gross, gst, tds: Math.round(gross * 0.02), ref: "", bkgId: "T1", client: "", emp: "", billNo,
});

describe("billing reconciliation", () => {
  it("reads the bill number column", () => {
    const { lines } = parseStatement([["Date", "Particulars", "Vch No.", "Debit", "Credit"], ["16-10-2026", "Max", "BL-2627UP047", 193747, ""]], { debitIsIn: true, amountIs: "either" });
    expect(lines[0].bill).toBe("BL-2627UP047");
  });
  it("normalises bill numbers", () => {
    expect(billKey("BL-2627UP047")).toBe(billKey("2627 up047"));
    expect(billOf("", "BL-2627UP047-01")).toBe("BL-2627UP047");
    expect(billOf("", "RP00012")).toBe("");
  });
  it("matches one bill booked as several lines, and reports a different amount and a missing bill", () => {
    const exp = [line("BL-1001-01", 1000, 180), line("BL-1001-02", 2000, 360), line("RP00005", 500, 90, "A/77"), line("RP00006", 100, 18, "A/78")];
    const st = [
      { row: 2, date: "2026-10-16", particulars: "x", ref: "1001", bill: "1001", value: 3540, either: false },
      { row: 3, date: "2026-10-16", particulars: "y", ref: "A/77", bill: "A/77", value: 590, either: false },
      { row: 4, date: "2026-10-16", particulars: "z", ref: "A/78", bill: "A/78", value: 200, either: false },
      { row: 5, date: "2026-10-16", particulars: "w", ref: "A/99", bill: "A/99", value: 7000, either: false },
    ];
    const r = reconcile(st, exp, { days: 5, title: "t", billing: true });
    const sheet = (n: string) => r.sheets.find((s) => s.name === n)!.rows;
    expect(sheet("Matched").map((m) => [m[3], m[1], m[13]])).toEqual([["4", "AMOUNT DIFFERS", 82], ["2", "Bill No and amount", 0], ["3", "Bill No and amount", 0]]);
    expect(sheet("In statement not in Exp").map((x) => x[3])).toEqual(["A/99"]);
    expect(sheet("In Exp not in statement")).toEqual([]);
  });
});

describe("Tally sales register in PDF", () => {
  const w = (x: number, y: number, str: string, width = str.length * 4.5) => ({ x, y, w: width, h: 9, str });
  it("reads a voucher number that starts left of its heading, and leaves out cancelled and total lines", () => {
    const { grid } = pdfStatement([[
      w(95, 100, "Date"), w(173, 100, "Particulars"), w(333, 100, "Vch Type"), w(534, 100, "Vch No.", 30), w(727, 100, "Debit", 30), w(848, 100, "Credit", 30),
      w(88, 120, "8-May-26"), w(155, 120, "AR LAND CRAFT"), w(333, 120, "Sales"), w(486, 120, "TR/GN/26-27/02", 70), w(690, 120, "1,63,716.00", 62),
      w(88, 140, "17-Aug-26"), w(174, 140, "(cancelled)"), w(333, 140, "Sales"), w(486, 140, "TR/GN/26-27/05", 70),
      w(174, 150, "Being Client Name- Someone"),
      w(600, 170, "Total:", 28), w(690, 170, "1,63,716.00", 62),
    ]]);
    expect(grid.slice(1)).toEqual([["8-May-26", "AR LAND CRAFT", "Sales", "TR/GN/26-27/02", 163716, ""]]);
  });
});
