// A Tally bank book in PDF: words and their places -> statement rows.
import { describe, expect, it } from "vitest";
import { pdfStatement, type PdfWord } from "../src/lib/reco/pdf";
import { parseStatement } from "../src/lib/reco/statement";

const w = (x: number, y: number, str: string, width = str.length * 5): PdfWord => ({ x, y, w: width, h: 9, str });
const money = (right: number, y: number, str: string) => w(right - str.length * 5, y, str);
const head = (y: number) => [w(20, y, "Date"), w(90, y, "Particulars"), w(230, y, "Vch Type"), w(330, y, "Vch No."), money(450, y, "Debit"), money(540, y, "Credit")];

const page1 = [
  w(200, 10, "Yes Bank Ltd Book"), ...head(40),
  w(20, 60, "1-Apr-26 Cr"), w(90, 60, "Opening Balance"), money(450, 60, "1,000.00"),
  w(20, 75, "5-Apr-26"), w(70, 75, "Dr"), w(90, 75, "Tata Capital"), w(230, 75, "Payment"), money(365, 75, "9"), money(540, 75, "300.00"),
  w(130, 87, "being amount paid to"), w(260, 87, "tata capital"),
  w(70, 100, "Cr"), w(90, 100, "Pooja Infotech"), w(230, 100, "Receipt"), money(365, 100, "6"), money(450, 100, "500.00"),
  w(90, 120, "Carried Over"), money(450, 120, "1,500.00"), money(540, 120, "300.00"), w(500, 130, "continued ..."),
];
const page2 = [
  ...head(30), w(90, 45, "Brought Forward"), money(450, 45, "1,500.00"), money(540, 45, "300.00"),
  w(20, 60, "7-Apr-26"), w(70, 60, "Dr"), w(90, 60, "Bank Charges"), w(230, 60, "Payment"), money(365, 60, "10"), money(540, 60, "24.37"),
  money(450, 80, "1,500.00"), money(540, 80, "324.37"),
  w(70, 95, "Dr"), w(90, 95, "Closing Balance"), money(540, 95, "1,175.63"),
  money(450, 110, "1,500.00"), money(540, 110, "1,500.00"),
];

describe("PDF statement", () => {
  const p = pdfStatement([page1, page2]);

  it("reads the entries, carries the date down and leaves out balances and page totals", () => {
    expect(p.grid).toEqual([
      ["Date", "Particulars", "Vch Type", "Vch No.", "Debit", "Credit"],
      ["5-Apr-26", "Tata Capital being amount paid to tata capital", "Payment", "9", "", 300],
      ["5-Apr-26", "Pooja Infotech", "Receipt", "6", 500, ""],
      ["7-Apr-26", "Bank Charges", "Payment", "10", "", 24.37],
    ]);
    expect(p.bankBook).toBe(true);
    expect(p.check).toMatchObject({ ok: true });
    expect(parseStatement(p.grid, { debitIsIn: true, amountIs: "either" }).lines.map((l) => [l.date, l.value])).toEqual([["2026-04-05", -300], ["2026-04-05", 500], ["2026-04-07", -24.37]]);
  });

  it("says so when the entries do not add up to the printed totals", () => {
    const short = pdfStatement([page1, page2.filter((x) => x.str !== "24.37")]);
    expect(short.check).toMatchObject({ ok: false });
  });

  it("refuses a scanned PDF", () => {
    expect(() => pdfStatement([[]])).toThrow(/no text/);
  });
});
