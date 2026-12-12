import { describe, expect, it } from "vitest";
import { EXP_DOWNLOAD_COLUMNS, EXP_TEMPLATE_COLUMNS, kindOfCol } from "@/lib/expLayout";

describe("Bill No column", () => {
  it("is in the Exp download and upload template, as a column to fill by hand", () => {
    expect(EXP_DOWNLOAD_COLUMNS).toContain("Bill No");
    expect(EXP_TEMPLATE_COLUMNS).toContain("Bill No");
    expect(kindOfCol("Bill No")).toBe("fill");
  });
});
