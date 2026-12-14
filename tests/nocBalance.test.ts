import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { nocBalance } from "@/lib/nocBalance";

const line = (DocNo: string, Head: string, rp: string, Gross: number, extra: Record<string, unknown> = {}) =>
  ({ DocNo, Head, "R/P": rp, Gross, Mode: "NOC", Project: "Alpha", Rcv_Builder: "B1", BkgID: "T1", Client: "C1", PayDate: "2026-11-01", ...extra });

describe("NOC balance", () => {
  const rows = [
    line("NOC-0001-01", "Brokerage Recd", "Receipt", 1000),
    line("NOC-0001-02", "Builder Deposit", "Payment", 600),
    line("RP00009", "Cost Adjusted", "Payment", 100, { Mode: "HDFC-TRPL", "Bill No": "NOC 0001" }), // paid by bank, tied by NOC No
    line("NOC-0002", "Brokerage Recd", "Receipt", 500, { Project: "Beta", Rcv_Builder: "B2" }),
    line("NOC-0002", "Builder Deposit", "Payment", 500, { Project: "Beta", Rcv_Builder: "B2" }),
    line("WIP-21", "Brokerage Recd", "Receipt", 750), // one number per line: netted per booking
    line("WIP-22", "Cost Adjusted", "Payment", 500),
    line("BL-1", "Brokerage Recd", "Receipt", 9999, { Mode: "Billing", "Bill No": "BL-1" }), // a bill, not a NOC
    line("RP00010", "Billed and Recd", "Receipt", 77, { Mode: "HDFC-TRPL", "Bill No": "BL-1" }),
  ];

  it("nets each NOC by number across documents and modes", () => {
    const r = nocBalance(rows, {}, "2026-12-01");
    expect(r.projects.map((p) => p.project)).toEqual(["Alpha"]);
    expect(r.projects[0].nocs.map((i) => [i.nocNo, i.kind, i.brokerage, i.deposit, i.adjusted, i.noc, i.wip, i.age]))
      .toEqual([["NOC-0001", "noc", 1000, -600, -100, 300, 0, 30], ["WIP (T1)", "wip", 750, 0, -500, 0, 250, 30]]);
    expect([r.total.noc, r.total.wip]).toEqual([300, 250]);
  });

  it("uses a typed NOC No ahead of the document number", () => {
    const r = nocBalance(rows.map((x) => (String(x.DocNo).startsWith("WIP") ? { ...x, "Bill No": "NOC-0001" } : x)), {}, "2026-12-01");
    expect(r.projects[0].nocs.map((i) => [i.nocNo, i.balance])).toEqual([["NOC-0001", 550]]);
  });

  it("leaves out nil NOCs and filters by Builder, Project and kind", () => {
    expect(nocBalance(rows, {}, "2026-12-01").count).toBe(2); // NOC-0002 is squared off
    expect(nocBalance(rows, { builder: "B2" }, "2026-12-01").projects).toEqual([]);
    expect(nocBalance(rows, { show: "wip" }, "2026-12-01").projects[0].nocs.map((i) => i.nocNo)).toEqual(["WIP (T1)"]);
    expect(nocBalance(rows, { show: "noc" }, "2026-12-01").projects[0].nocs.map((i) => i.nocNo)).toEqual(["NOC-0001"]);
    expect(nocBalance(rows, {}, "2026-12-01").options).toEqual({ builders: ["B1"], projects: ["Alpha"] });
  });
});
