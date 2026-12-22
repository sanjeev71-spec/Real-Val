import { describe, expect, it } from "vitest";
import { rejoinPlan } from "../src/lib/rejoinPlan";

const row = (id: number, changeDateFrom: string, changeDateTo: string | null) => ({ id, changeDateFrom, changeDateTo });

describe("Undo rejoin: rows to remove", () => {
  it("keeps the row before the break and removes the rejoin", () => {
    const p = rejoinPlan([row(179, "2026-11-01", null), row(103, "2025-12-24", "2026-03-01")])!;
    expect([p.keep.id, p.remove.map((r) => r.id)]).toEqual([103, [179]]);
  });
  it("removes every row after the last break, and only the last rejoin", () => {
    const p = rejoinPlan([row(1, "2024-01-01", "2024-03-31"), row(2, "2024-06-01", "2024-08-31"), row(3, "2025-01-01", "2025-02-28"), row(4, "2025-03-01", null)])!;
    expect([p.keep.id, p.remove.map((r) => r.id)]).toEqual([2, [3, 4]]);
  });
  it("finds nothing when the history has no break", () => {
    expect(rejoinPlan([row(1, "2024-01-01", "2024-02-29"), row(2, "2024-03-01", null)])).toBeNull();
    expect(rejoinPlan([row(1, "2024-01-01", null)])).toBeNull();
  });
});
