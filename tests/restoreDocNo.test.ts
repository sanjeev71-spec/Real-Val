import { describe, expect, it } from "vitest";
import { planRestore } from "../src/lib/restoreDocNo";

const e = (id: number, docNo: string, docBase: string, lineNo: number | null = null) => ({ id, docNo, docBase, lineNo });
const merge = [{ id: 1, lines: [{ id: 1, docNo: "RP00001" }, { id: 2, docNo: "RP00002" }] }];

describe("old Doc Nos after a merge", () => {
  it("puts back the number from before the first merge, keeping the document", () => {
    const later = [...merge, { id: 2, lines: [{ id: 2, docNo: "RP00001-02" }] }];
    expect(planRestore(later, [e(1, "RP00001-01", "RP00001", 1), e(2, "RP00001-02", "RP00001", 2)])).toMatchObject([
      { id: 1, old: "RP00001", docBase: "RP00001", problem: "" }, { id: 2, old: "RP00002", docBase: "RP00001", lineNo: 2, problem: "" },
    ]);
  });
  it("lists nothing for an entry that has its old number", () => {
    expect(planRestore(merge, [e(1, "RP00001", "RP00001", 1), e(2, "RP00002", "RP00001", 2)])).toEqual([]);
  });
  it("takes an entry that was split out since back under its old number", () => {
    expect(planRestore(merge, [e(2, "RP00009", "RP00009")])).toMatchObject([{ id: 2, old: "RP00002", docBase: "RP00002", lineNo: null, problem: "" }]);
  });
  it("does not restore a number another entry has taken", () => {
    const rows = planRestore(merge, [e(2, "RP00001-02", "RP00001", 2), e(7, "RP00002", "RP00002")]);
    expect(rows[0].problem).toContain("another entry");
  });
});
