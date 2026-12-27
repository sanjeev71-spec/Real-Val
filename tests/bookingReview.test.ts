import { describe, expect, it } from "vitest";
import { reviewBookings, reviewExp, reviewPeople, reviewQuery } from "../src/lib/bookingReview";

const bk = [
  { BkgID: "X1", Client: "Asha Rao", Project: "Green Park", Emp: "A~E1", Director: "D~E9", FormStatus: "Live", L0_Emp: "A~E1", BkgLoginDate: "2026-01-01" },
  { BkgID: "X10", Client: "Ravi Kumar", Project: "Green Park", Emp: "B~E2", Director: "K~E8", FormStatus: "Not Live", BkgLoginDate: "2026-02-01" },
];
const ids = (q: Record<string, string>) => reviewBookings(bk, (k) => q[k]).map((r) => r.BkgID);

describe("booking review", () => {
  it("shows nothing until a box is filled, and combines the boxes", () => {
    expect(ids({})).toEqual([]);
    expect(ids({ Project: "green" })).toEqual(["X10", "X1"]);
    expect(ids({ Project: "green", Client: "asha" })).toEqual(["X1"]);
  });
  it("searches by Director name and by one or more FormStatus", () => {
    expect(ids({ Director: "k" })).toEqual(["X10"]);
    expect(ids({ status: "Live" })).toEqual(["X1"]);
    expect(ids({ status: "Live|Not Live" })).toEqual(["X10", "X1"]);
    expect(ids({ status: "Live|Not Live", Client: "ravi" })).toEqual(["X10"]);
  });
  it("takes a full BkgID exactly, a part loosely, and several ids", () => {
    expect(ids({ BkgID: "x1" })).toEqual(["X1"]);
    expect(ids({ BkgID: "x" })).toEqual(["X10", "X1"]);
    expect(ids({ BkgID: "X1, X10" })).toEqual(["X10", "X1"]);
  });
  it("collects the Exp lines and the people", () => {
    const exp = [
      { BkgID: "x1", Head: "Brok" },
      { BkgID: "X1", Head: "Brok" },
      { BkgID: "X1", Head: "Brok" },
      { BkgID: "Z", Head: "Brok" },
    ];
    const mine = reviewExp(exp, [bk[0]]);
    expect(mine).toHaveLength(3);
    expect(reviewPeople([bk[0]])).toEqual([{ code: "E1", name: "A", roles: ["Associate", "L0"] }, { code: "E9", name: "D", roles: ["Director"] }]);
  });
});

describe("booking review defaults", () => {
  it("ticks Live and Not Live until something else is sent, without searching by itself", () => {
    expect(reviewQuery({})).toEqual({ q: { status: "live|not live" }, searched: false });
    expect(reviewQuery({ Client: "asha" }).q.status).toBe("live|not live");
    expect(reviewQuery({ st: "1", Client: "asha" }).q.status).toBeUndefined();
    expect(reviewQuery({ st: "1", status: ["Cancel", "OA"] })).toMatchObject({ q: { status: "Cancel|OA" }, searched: true });
  });
});
