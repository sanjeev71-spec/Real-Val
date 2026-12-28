import { describe, expect, it } from "vitest";
import { planFromFile } from "../src/lib/validate";

describe("payment plan read from an uploaded file", () => {
  it("turns what Excel made of a plan back into the plan", () => {
    for (const v of [33147, "33147", "1990-10-01", new Date(Date.UTC(1990, 9, 1)), "Oct-90", "Oct-1990"]) expect(planFromFile(v)).toBe("10-90");
    expect(planFromFile("1988-12-01")).toBe("12-88");
  });
  it("leaves every other value as it is", () => {
    for (const v of ["10-90", "40-60", "30-30-40", "CLP, 10-90", "DP", "0", 0, "12345", "1990-10-15", "", null]) expect(planFromFile(v)).toBe(v);
  });
});
