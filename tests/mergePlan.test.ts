import { describe, expect, it } from "vitest";
import { mergePlan } from "../src/lib/mergePlan";

const row = (id: number, changeDateFrom: string, changeDateTo: string | null, more: Record<string, unknown> = {}) =>
  ({ id, changeDateFrom, changeDateTo, exitDate: changeDateTo, designation: "BDM", reportingHead: "A~1", daysWorked: id, ...more });

describe("mergePlan", () => {
  it("joins back-to-back rows with the same details, keeping the latest", () => {
    const plan = mergePlan([row(3, "2026-12-01", null), row(1, "2026-11-01", "2026-11-25"), row(2, "2026-11-26", "2026-11-30", { salary: "" })]);
    expect(plan).toHaveLength(1);
    expect(plan[0].keep.id).toBe(3);
    expect(plan[0].from).toBe("2026-11-01");
    expect(plan[0].remove.map((r) => r.id)).toEqual([1, 2]);
  });
  it("leaves rows whose details differ", () => {
    expect(mergePlan([row(1, "2026-11-26", "2026-11-30", { designation: "BDE" }), row(2, "2026-12-01", null)])).toEqual([]);
  });
  it("leaves a break, and a row with a separate exit date", () => {
    expect(mergePlan([row(1, "2026-11-26", "2026-11-30"), row(2, "2026-12-02", null)])).toEqual([]);
    expect(mergePlan([row(1, "2026-11-26", "2026-11-30", { exitDate: "2026-11-28" }), row(2, "2026-12-01", null)])).toEqual([]);
  });
});
