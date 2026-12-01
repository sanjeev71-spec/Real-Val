import "server-only";
import type ExcelJS from "exceljs";
import { asc } from "drizzle-orm";
import { getDb, schema as s } from "./db";
import { activeModes, expHeadList } from "./data";
import { FORM_STATUSES, PROPERTY_TYPES, SOURCES_OF_LEAD } from "./fields";
import { FILL_COLOUR } from "./expLayout";

// Drop-downs on the typed (green) columns of the Excel downloads and templates. The choices come from the site's own masters and are
// written to a hidden "Lists" sheet (Excel cannot hold a long list inside the rule itself). Each drop-down only WARNS on a value that is
// not in the list, so [clear] and other deliberate values can still be typed; the upload checks every value anyway.

export type DropLists = Record<string, string[]>;

/** Which list each column heading uses (the same heading in Bkg, Exp and Emp sheets uses the same list). */
const COLUMN_LIST: Record<string, string> = {
  FormStatus: "FormStatus", SourceOfLead: "SourceOfLead", PropertyType: "PropertyType", Project: "Project",
  Emp: "Employee", ReportingHead: "Employee", "Reportees Move To": "Employee",
  Branch: "Branch", Type: "Type", Company: "Company", Gender: "Gender", Status: "Status", Applicable: "Applicable",
  Head: "Head", Mode: "Mode", "R/P": "R/P",
};

const uniq = (a: unknown[]) => [...new Set(a.map((x) => String(x ?? "").trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y));

export async function loadDropLists(): Promise<DropLists> {
  const db = await getDb();
  const [emps, projects, heads, modes] = await Promise.all([
    db.select({ emp: s.employees.emp, branch: s.employees.branch, type: s.employees.type, company: s.employees.company, gender: s.employees.gender }).from(s.employees),
    db.select({ name: s.projects.name }).from(s.projects).orderBy(asc(s.projects.name)),
    expHeadList(),
    activeModes(),
  ]);
  return {
    FormStatus: [...FORM_STATUSES], SourceOfLead: [...SOURCES_OF_LEAD], PropertyType: [...PROPERTY_TYPES],
    Project: uniq(projects.map((p) => p.name)),
    Employee: uniq(emps.map((e) => e.emp)),
    Branch: uniq(emps.map((e) => e.branch)), Type: uniq(emps.map((e) => e.type)), Company: uniq(emps.map((e) => e.company)),
    Gender: uniq(["Male", "Female", ...emps.map((e) => e.gender)]),
    Status: ["Active", "Inactive"], Applicable: ["Y", "N"],
    Head: uniq(heads.map((h) => h.head)), Mode: uniq(modes), "R/P": ["Receipt", "Payment"],
  };
}

// one Lists sheet per workbook: list name -> its range
const listRanges = new WeakMap<ExcelJS.Workbook, Map<string, string>>();
const loaded = new WeakMap<ExcelJS.Workbook, Promise<DropLists>>();

function rangeOf(wb: ExcelJS.Workbook, name: string, values: string[]): string | null {
  if (!values.length) return null;
  let m = listRanges.get(wb);
  if (!m) { m = new Map(); listRanges.set(wb, m); }
  const have = m.get(name);
  if (have) return have;
  const ws = wb.getWorksheet("Lists") ?? wb.addWorksheet("Lists", { state: "hidden" });
  const col = m.size + 1;
  const c = ws.getColumn(col);
  c.width = Math.min(40, Math.max(12, ...values.map((v) => v.length + 2)));
  ws.getCell(1, col).value = name;
  ws.getCell(1, col).font = { bold: true };
  values.forEach((v, i) => (ws.getCell(i + 2, col).value = v));
  const r = `Lists!$${c.letter}$2:$${c.letter}$${values.length + 1}`;
  m.set(name, r);
  return r;
}

/**
 * Adds the drop-downs to one sheet, from row 2 to lastRow. Only columns whose heading is green (typed by hand) get one,
 * unless allTyped is set (templates whose every column is typed). Lists are loaded once per workbook.
 */
export async function addDropDowns(ws: ExcelJS.Worksheet, lastRow: number, opts: { allTyped?: boolean; lists?: DropLists } = {}) {
  const wb = ws.workbook;
  let p = loaded.get(wb);
  if (!p) { p = opts.lists ? Promise.resolve(opts.lists) : loadDropLists(); loaded.set(wb, p); }
  const lists = await p;
  const hdr = ws.getRow(1);
  const add = (ws as unknown as { dataValidations: { add: (range: string, rule: ExcelJS.DataValidation) => void } }).dataValidations;
  hdr.eachCell((cell, col) => {
    const name = COLUMN_LIST[String(cell.value ?? "").trim()];
    if (!name) return;
    const fill = cell.fill as ExcelJS.FillPattern | undefined;
    if (!opts.allTyped && fill?.fgColor?.argb !== FILL_COLOUR) return; // grey = built in, not typed
    const range = rangeOf(wb, name, lists[name] ?? []);
    if (!range) return;
    const L = ws.getColumn(col).letter;
    add.add(`${L}2:${L}${Math.max(lastRow, 2)}`, {
      type: "list", allowBlank: true, formulae: [range],
      showErrorMessage: true, errorStyle: "warning", errorTitle: String(cell.value),
      error: "Not in the list from the site's masters. Keep it only if you are sure ([clear] is fine) - the upload checks every value.",
    });
  });
}
