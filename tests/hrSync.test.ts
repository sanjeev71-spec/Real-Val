import { describe, expect, it } from "vitest";
import { codeGaps, compareHr, hrBatches, reviewSheets, hrDate, hrUploadRows, type EmpNow } from "../src/lib/hrSync";

const emp = (o: Partial<EmpNow>): EmpNow => ({ emp: "Asha~TV0001", reportingHead: "Boss~TV0009", changeDateFrom: "2024-01-01", changeDateTo: null, designation: "Asst. Manager Sales", department: "Sales", branch: "Noida", doj: "2024-01-01", gender: "Female", mobile: "9800000000", email: null, dob: null, salary: "25000", fatherName: null, motherName: null, permanentAddress: null, currentAddress: null, pan: null, aadhaar: null, ...o });
const boss = emp({ emp: "Boss~TV0009", reportingHead: "Boss~TV0009", designation: "Director", gender: "Male", salary: null, mobile: null });
const hr = (o: Record<string, unknown>) => ({ STATUS: "Active", "EMP CODE": "TV0001", NAME: "Asha", GENDER: "Female", "DESIGNATION ": "Assistant Manager-Sales", Department: "Sales", "REPORTING HEAD CODE": "TV0009", LOCATION: "Noida Sec- 62", " DOJ": "01/01/2024", "CONTACT NO.": "98000 00000", AMOUNT: "1968-06-11", ...o });
const bossRow = hr({ "EMP CODE": "TV0009", NAME: "Boss", GENDER: "Male", "DESIGNATION ": "Director", "REPORTING HEAD CODE": "TV0009", "CONTACT NO.": "", AMOUNT: "" });

describe("HR sync comparison", () => {
  it("reads HR dates", () => {
    expect(hrDate("5 April 2024")).toBe("2024-04-05");
    expect(hrDate("05/04/24")).toBe("2024-04-05");
    expect(hrDate("#REF!")).toBe("");
  });

  it("finds nothing when only the writing differs, and ignores junk", () => {
    const r = compareHr([hr({ "PAN NUMBER": "#REF!", "CURRENT ADDRESS": "Same" }), bossRow], [emp({ salary: "24999" }), boss]);
    expect(r.items.map((i) => i.field)).toEqual(["Salary"]); // the date-formatted amount is read as its number
  });

  it("lists changes, exits and new joiners, and builds upload rows", () => {
    const r = compareHr([
      hr({ "DESIGNATION ": "Sales Manager", "CONTACT NO.": "9811111111", AMOUNT: "" }),
      bossRow,
      hr({ "EMP CODE": "TV0002", NAME: "Ravi", GENDER: "Male", STATUS: "InActive", DOE: "31/03/2026" }),
      hr({ "EMP CODE": "TV0003", NAME: "Neha", " DOJ": "1 December 2026", AMOUNT: "" }),
      hr({ "EMP CODE": "TV0004", NAME: "Old", STATUS: "InActive" }),
    ], [emp({ salary: null }), boss, emp({ emp: "Ravi~TV0002", designation: "BDE" })]);
    expect(r.items.map((i) => [i.kind, i.code, i.field])).toEqual([["new", "TV0003", "New employee"], ["exit", "TV0002", "Exit Date"], ["change", "TV0001", "Designation"], ["correct", "TV0001", "Mobile"]]);
    const files = hrUploadRows(r.items, { effectiveFrom: "2026-12-01", designationAsCorrection: false });
    expect(files.map((f) => f.action)).toEqual(["New", "Correct", "Change", "Exit"]);
    expect(files[2].rows[0]).toEqual({ Action: "Change", "Emp Code": "TV0001", "Effective From": "2026-12-01", Designation: "Sales Manager" });
    expect(files[0].rows[0]).toMatchObject({ Name: "Neha", ReportingHead: "Boss~TV0009", DOJ: "2026-12-01", Branch: "Noida" });
  });

  it("skips codes whose Active rows disagree", () => {
    const r = compareHr([hr({}), hr({ "DESIGNATION ": "VP Sales" }), bossRow], [emp({}), boss]);
    expect(r.items).toEqual([]);
    expect(r.issues[0]).toContain("disagree");
  });
});

describe("HR sync guards", () => {
  it("refuses a sheet without a code or reporting head column, or with a Status column and nobody Active", () => {
    expect(() => compareHr([{ NAME: "Asha", "REPORTING HEAD CODE": "TV0009" }], [emp({})])).toThrow(/Emp Code/);
    expect(() => compareHr([{ "EMP CODE": "TV0001", NAME: "Asha" }], [emp({})])).toThrow(/Reporting head/);
    expect(() => compareHr([hr({ STATUS: "InActive" })], [emp({})])).toThrow(/Active/);
  });
  it("without a Status column takes everyone as working, with a note", () => {
    const r = compareHr([{ "EMP CODE": "TV0001", NAME: "Asha", "REPORTING HEAD CODE": "TV0009" }, { "EMP CODE": "TV0009", NAME: "Boss", "REPORTING HEAD CODE": "TV0009" }], [emp({}), boss]);
    expect(r.items).toEqual([]);
    expect(r.issues[0]).toMatch(/no Status/);
  });
});

describe("HR sync batches", () => {
  it("saves a few employees at a time, one person's lines together, new joiners first in one go", () => {
    const line = (kind: string, code: string, field: string) => ({ kind, code, key: `${code}|${field}` }) as never;
    const got = hrBatches([line("correct", "A", "Mobile"), line("correct", "B", "DOB"), line("new", "N1", "new"), line("new", "N2", "new"), line("correct", "A", "PAN"), line("exit", "C", "Exit")], 1);
    expect(got).toEqual([["N1|new", "N2|new"], ["A|Mobile", "A|PAN"], ["B|DOB"], ["C|Exit"]]);
  });
});

describe("HR sync review list", () => {
  it("lists head and director codes that are not in Emp, from both sides", () => {
    const got = codeGaps([hr({ "DIRECTOR CODE": "TV0099", "DIRECTOR NAME": "Zed" })], [{ ...emp({}), director: "Gone~TV0088" }, boss]);
    expect(got.map((g) => [g.source, g.column, g.missing, g.given])).toEqual([["HR sheet", "Director", "TV0099", "Zed"], ["Emp", "Director", "TV0088", "Gone"]]);
  });
  it("puts each person to check on their own row", () => {
    const [, checks] = reviewSheets({ items: [], gaps: [], issues: ["TV0001 Asha: new in HR but the DOJ is blank or unreadable", "Working in TRPL but not in the HR sheet (2): A~TV0002, B~TV0003"] });
    expect(checks.rows.slice(1).map((r) => r.slice(0, 2))).toEqual([["TV0001", "Asha"], ["TV0002", "A"], ["TV0003", "B"]]);
  });
});

describe("HR file in our Emp layout (history rows, other headings)", () => {
  const H = (o: Record<string, unknown>) => ({ Emp: "Asha~100001", ReportingHead: "Boss~100009", Status: "Active", Type: "Sales", Branch: "Noida", Designation: "BDE", DOJ: "2024-01-01", ChangeDateFrom: "2024-01-01", ChangeDateTo: "", Mobile: "9800000000", ...o });
  const me = emp({ emp: "Asha~100001", reportingHead: "Boss~100009", designation: "BDE", changeDateFrom: "2024-01-01", type: "Sales" });
  const bs = emp({ emp: "Boss~100009", reportingHead: "Boss~100009", designation: "Director", mobile: null, salary: null, gender: null, type: "Sales" });
  const bossH = H({ Emp: "Boss~100009", ReportingHead: "Boss~100009", Designation: "Director", Mobile: "" });

  it("maps the headings and uses only the latest period of each employee", () => {
    const r = compareHr([H({ ChangeDateTo: "2025-03-31", Designation: "Trainee" }), H({ ChangeDateFrom: "2025-04-01" }), bossH], [me, bs]);
    expect(r.mapping.fields.find((x) => x.field === "Emp (Name~Code)")?.header).toBe("Emp");
    expect(r.mapping.fields.find((x) => x.field === "Branch")?.header).toBe("Branch");
    expect(r.items).toEqual([]);
  });

  it("dates a change from HR's latest period, reads a closed latest period as the exit and a head given as a name", () => {
    const r = compareHr([
      H({ ChangeDateFrom: "2026-11-01", Designation: "Sales Manager", ReportingHead: "Boss" }),
      bossH,
      H({ Emp: "Ravi~100002", ChangeDateTo: "2026-10-31", Status: "Active" }),
    ], [me, bs, emp({ emp: "Ravi~100002", reportingHead: "Boss~100009", designation: "BDE", type: "Sales" })]);
    expect(r.items.map((i) => [i.kind, i.code, i.field, i.to])).toEqual([["exit", "100002", "Exit Date", "31-10-2026"], ["change", "100001", "Designation", "Sales Manager"]]);
    const files = hrUploadRows(r.items, { effectiveFrom: "2026-12-01", designationAsCorrection: false });
    expect(files.find((x) => x.action === "Change")?.rows[0]["Effective From"]).toBe("2026-11-01");
  });
});

describe("HR file where ChangeDateTo holds a cut-off date for open periods", () => {
  it("reads the period end from DOExit/Change (blank = still working)", () => {
    const row = (o: Record<string, unknown>) => ({ Emp: "Asha~100001", ReportingHead: "Boss~100009", Status: "Active", DOJ: "2024-01-01", ChangeDateFrom: "2024-01-01", ChangeDateTo: "2026-10-31", "DOExit/Change": "", ...o });
    const cur = [
      emp({ emp: "Asha~100001", reportingHead: "Boss~100009", changeDateFrom: "2024-01-01" }),
      emp({ emp: "Boss~100009", reportingHead: "Boss~100009", changeDateFrom: "2024-01-01" }),
      emp({ emp: "Ravi~100002", reportingHead: "Boss~100009", changeDateFrom: "2024-01-01" }),
    ];
    const r = compareHr([row({}), row({ Emp: "Boss~100009" }), row({ Emp: "Ravi~100002", Status: "Inactive", "DOExit/Change": "2026-03-01", ChangeDateTo: "2026-03-01" })], cur.map((c) => ({ ...c, designation: null, department: null, branch: null, gender: null, mobile: null, salary: null })));
    expect(r.counts.hrActive).toBe(2);
    expect(r.items.map((i) => [i.kind, i.code, i.to])).toEqual([["exit", "100002", "01-03-2026"]]);
  });
});
