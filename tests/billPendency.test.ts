import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { billPendency } from "@/lib/billPendency";

const line = (Head: string, Mode: string, Gross: number, extra: Record<string, unknown> = {}) => ({ Head, Mode, Gross, GST: 0, TDS: 0, "R/P": "Receipt", Project: "Alpha", Rcv_Builder: "B1", PayDate: "2026-11-01", DocNo: "D1", ...extra });
const bill = (billNo: string, gross: number, extra = {}) => line("Brokerage Recd", "Billing", gross, { "Bill No": billNo, DocNo: billNo, ...extra });

describe("Bill pendency", () => {
  const rows = [
    bill("TRPL/26-27/001", 1000, { GST: 180, TDS: 20 }),
    bill("TRPL/26-27/002", 500),
    line("Billed and Recd", "HDFC-TRPL", 1160, { "Bill No": "TRPL/26-27/001" }),
    line("Billed and Recd", "HDFC-TRPL", 200), // no bill no: on account
    line("Billed and Recd", "HDFC-TRPL", 50, { "Bill No": "XYZ/999" }), // unknown bill no: on account
    line("Billed and Recd", "HDFC-TRPL", 70, { Project: null }), // nothing to adjust it against
    line("Brokerage Recd", "HDFC-TRPL", 500, { "Bill No": "TRPL/26-27/002" }), // other head: listed, not counted
  ];
  it("sets receipts against bills, the rest on account of the project", () => {
    const r = billPendency(rows, {}, "2026-12-01");
    const p = r.projects[0];
    expect(p.bills.map((b) => [b.billNo, b.billed, b.received, b.balance, b.age])).toEqual([["TRPL/26-27/002", 500, 0, 500, 30]]);
    expect([p.billed, p.received, p.outstanding, p.onAccount, p.net]).toEqual([1660, 1160, 500, 250, 250]);
    expect(r.total.net).toBe(250);
    expect(r.unadjusted.map((e) => e.amount)).toEqual([70]);
    expect(r.otherHead.map((e) => e.amount)).toEqual([500]);
  });
  it("filters by Builder and by Project, and offers only that builder's projects", () => {
    const two = [...rows, bill("TRPL/26-27/003", 900, { Project: "Beta", Rcv_Builder: "B2" })];
    const names = (f: { builder?: string; project?: string }) => billPendency(two, f, "2026-12-01").projects.map((p) => p.project);
    expect(names({})).toEqual(["Beta", "Alpha"]);
    expect(names({ builder: "B2" })).toEqual(["Beta"]);
    expect(names({ project: "Alpha" })).toEqual(["Alpha"]);
    expect(billPendency(two, { builder: "B1" }, "2026-12-01").options).toEqual({ builders: ["B1", "B2"], projects: ["Alpha"] });
  });
  it("shows paid bills only with All, and adds up split lines of one bill", () => {
    const r = billPendency([...rows, bill("TRPL/26-27/002", 100)], { show: "all" }, "2026-12-01");
    expect(r.projects[0].bills.map((b) => [b.billNo, b.billed])).toEqual([["TRPL/26-27/001", 1160], ["TRPL/26-27/002", 600]]);
    expect(billPendency(rows, { project: "other" }, "2026-12-01").projects).toEqual([]);
  });
});
