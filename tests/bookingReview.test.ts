import { describe, expect, it } from "vitest";
import { expByHeadMode, reviewBookings, reviewExp, reviewPeople } from "../src/lib/bookingReview";

const bk = [
  { BkgID: "X1", Client: "Asha Rao", Project: "Green Park", Emp: "A~E1", Director: "D~E9", L0_Emp: "A~E1", BkgLoginDate: "2026-01-01" },
  { BkgID: "X10", Client: "Ravi Kumar", Project: "Green Park", Emp: "B~E2", Director: "D~E9", BkgLoginDate: "2026-02-01" },
];
const ids = (q: Record<string, string>) => reviewBookings(bk, (k) => q[k]).map((r) => r.BkgID);

describe("booking review", () => {
  it("shows nothing until a box is filled, and combines the boxes", () => {
    expect(ids({})).toEqual([]);
    expect(ids({ Project: "green" })).toEqual(["X10", "X1"]);
    expect(ids({ Project: "green", Client: "asha" })).toEqual(["X1"]);
  });
  it("takes a full BkgID exactly, a part loosely, and several ids", () => {
    expect(ids({ BkgID: "x1" })).toEqual(["X1"]);
    expect(ids({ BkgID: "x" })).toEqual(["X10", "X1"]);
    expect(ids({ BkgID: "X1, X10" })).toEqual(["X10", "X1"]);
  });
  it("collects Exp lines, totals by Head and Mode, and the people", () => {
    const exp = [
      { BkgID: "x1", Head: "Brok", Mode: "Chq", SignedGross: -100 },
      { BkgID: "X1", Head: "Brok", Mode: "Billing", SignedGross: 100 },
      { BkgID: "X1", Head: "Brok", Mode: "Chq", SignedGross: -50 },
      { BkgID: "Z", Head: "Brok", Mode: "Chq", SignedGross: -5 },
    ];
    const mine = reviewExp(exp, [bk[0]]);
    expect(mine).toHaveLength(3);
    expect(expByHeadMode(mine).map((h) => [h.mode, h.count, h.net])).toEqual([["Billing", 1, 100], ["Chq", 2, -150]]);
    expect(reviewPeople([bk[0]])).toEqual([{ code: "E1", name: "A", roles: ["Associate", "L0"] }, { code: "E9", name: "D", roles: ["Director"] }]);
  });
});
