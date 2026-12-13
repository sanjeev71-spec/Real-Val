import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { computeBooking, type BookingInput } from "@/lib/calc/booking";
import { linkCancel } from "@/lib/validate";
import { FORM_STATUSES, OPEN_STATUSES, SOLD_STATUSES } from "@/lib/fields";

const ctx = {
  exp: [], allBkgIds: ["X1"], rcra: [{ rcra: "RA Close", ra: 1 }], overrides: [],
  hierarchy: { codeByName: () => "", directorNameAt: () => "", chainCodes: () => "", shareList: () => [], nameAt: () => "", revShareAt: () => 0, rowAt: () => -1 },
} as never;
const booking = (FormStatus: string) => computeBooking({ BkgID: "X1", FormStatus, Area: 1000, BSPPSF: 5000, CSlab: 0.05, CSlabType: "%BSP", DSlab: 0.04, DSlabType: "%BSP", "RC/RA": "RC open", BkgMonth: "2026-10-01", BkgLoginDate: "2026-10-05" } as unknown as BookingInput, ctx);

describe("Cancel goes together with RC/RA", () => {
  const link = (s: string, rc: string, base?: [string, string]) => { const d = linkCancel({ FormStatus: s, "RC/RA": rc }, base && { FormStatus: base[0], "RC/RA": base[1] }); return [d.FormStatus, d["RC/RA"]]; };
  it("links a newly made Cancel either way", () => {
    expect(link("Cancel", "RC open", ["Live", "RC open"])).toEqual(["Cancel", "Cancel"]);
    expect(link("Live", "Cancel", ["Live", "RC open"])).toEqual(["Cancel", "Cancel"]);
    expect(link("Cancel", "RA Close/Cancel", ["Live", "RA Close"])).toEqual(["Cancel", "RA Close/Cancel"]);
    expect(link("Cancel", "RA Close")).toEqual(["Cancel", "Cancel"]);
  });
  it("leaves Matured, and old mismatches, as they are", () => {
    expect(link("Matured", "RA Close", ["Live", "RA Close"])).toEqual(["Matured", "RA Close"]);
    expect(link("Matured", "Cancel", ["Matured", "RA Close"])).toEqual(["Matured", "Cancel"]);
    expect(link("Cancel", "RC open", ["Cancel", "RC open"])).toEqual(["Cancel", "RC open"]);
    expect(link("Live", "Cancel", ["Live", "Cancel"])).toEqual(["Live", "Cancel"]);
  });
});

describe("Matured booking form status", () => {
  it("is an allowed status, counts as sold, does not hold the unit", () => {
    expect(FORM_STATUSES).toEqual(["Not Live", "Live", "Matured", "Cancel", "OA", "IC Bkg"]);
    expect(SOLD_STATUSES).toContain("Matured");
    expect(OPEN_STATUSES).not.toContain("Matured");
  });
  it("keeps the revenue of a Live booking but has nothing to collect", () => {
    const live = booking("Live"), m = booking("Matured");
    for (const k of ["CoRev", "CoRevRA", "DirectorRevenue", "AssociateRevenue", "TotalCostAmt"]) expect(m[k]).toEqual(live[k]);
    expect(Number(live.FutDue) + Number(live.PendDue)).toBeGreaterThan(0);
    expect([m.PendDue, m.FutDue, m.Recoverable]).toEqual([0, 0, 0]);
  });
});
