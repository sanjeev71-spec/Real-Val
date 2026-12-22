// HR sync: compares HR's employee sheet with the current Emp rows and lists each difference for review.
// Pure functions (browser reads the file, the server compares): nothing here writes anything.
// HR values that are blank or unreadable never propose a change, so our data is not emptied from the HR file.
// Columns are found by meaning, not by one fixed heading: each field accepts the usual HR headings and our own Emp headings.
import { codeOf } from "./calc/excel";
import { COMPANY } from "./company";

/** The sheet used when the file has it (TRPL's MIS file); otherwise the sheet whose headings look most like an employee list. */
export const HR_SHEET = "Master Data";
export const APP = COMPANY.key === "trpl" ? "TRPL" : "RealV";
export type HrRow = Record<string, unknown>;
export type HrKind = "new" | "correct" | "change" | "exit" | "rejoin";

/** The part of an Emp history row that is compared (the current period of each employee). */
export interface EmpNow {
  emp: string; reportingHead: string; changeDateFrom: string; changeDateTo: string | null;
  designation: string | null; department: string | null; branch: string | null; doj: string | null; gender: string | null;
  mobile: string | null; email: string | null; dob: string | null; salary: string | null; fatherName: string | null;
  motherName: string | null; permanentAddress: string | null; currentAddress: string | null; pan: string | null; aadhaar: string | null;
  bankName?: string | null; bankAccount?: string | null; ifsc?: string | null; type?: string | null; company?: string | null; minSalary?: string | null;
}

export interface HrItem {
  /** code | field | HR value: a discarded item stays hidden until HR changes that value */
  key: string;
  kind: HrKind;
  code: string;
  name: string;
  /** Emp upload column (New / Exit / Rejoin: a heading for the line) */
  field: string;
  from: string;
  to: string;
  /** the Emp upload cells this line adds (a change may carry its own "Effective From", from a history file) */
  cells: Record<string, unknown>;
}
/** Which HR heading was used for each field ("" = not in the file), and the HR headings that were not used. */
export interface HrMapping { fields: { field: string; header: string }[]; unused: string[] }
export interface HrComparison { items: HrItem[]; issues: string[]; counts: { hrRows: number; hrCodes: number; hrActive: number; matched: number }; mapping: HrMapping }

const s = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const JUNK = /^(#.*|n\/?a|na|nil|none|-+|\.+|same|0)$/i;
const val = (v: unknown) => (JUNK.test(s(v)) ? "" : s(v));
const loose = (v: unknown) => s(v).toLowerCase().replace(/[^a-z0-9]/g, "");
const title = (v: unknown) => loose(s(v).toLowerCase().replace(/\basst\b\.?/g, "assistant").replace(/\bsr\b\.?/g, "senior"));

/** Field → accepted headings (compared without case, spaces or punctuation). First heading found in the file wins. */
export const HR_FIELDS: Record<string, { label: string; names: string[] }> = {
  code: { label: "Emp Code", names: ["EMP CODE", "EMPLOYEE CODE", "EMP ID", "EMPLOYEE ID", "E CODE", "EMP NO", "EMPLOYEE NO", "EMPLOYEE NUMBER", "CODE"] },
  name: { label: "Name", names: ["NAME", "EMPLOYEE NAME", "EMP NAME", "FULL NAME", "NAME OF EMPLOYEE"] },
  emp: { label: "Emp (Name~Code)", names: ["EMP", "EMPLOYEE"] },
  status: { label: "Status", names: ["STATUS", "EMPLOYEE STATUS", "EMP STATUS", "ACTIVE", "ACTIVE / INACTIVE", "WORKING STATUS"] },
  changeFrom: { label: "Period from (history file)", names: ["CHANGEDATEFROM", "CHANGE DATE FROM", "PERIOD FROM"] },
  periodEnd: { label: "Period end (history file)", names: ["DOEXIT/CHANGE", "DO EXIT/CHANGE", "DOEXIT / CHANGE", "DATE OF EXIT/CHANGE"] },
  changeTo: { label: "Period to (history file)", names: ["CHANGEDATETO", "CHANGE DATE TO", "PERIOD TO"] },
  doe: { label: "Exit date", names: ["DOE", "EXIT DATE", "DATE OF EXIT", "LWD", "LAST WORKING DAY", "LAST WORKING DATE", "DATE OF LEAVING", "DOL", "RELIEVING DATE", "LEAVING DATE"] },
  headCode: { label: "Reporting head code", names: ["REPORTING HEAD CODE", "REPORTING MANAGER CODE", "REPORTING TO CODE", "RM CODE", "MANAGER CODE", "RH CODE", "TL CODE"] },
  head: { label: "Reporting head", names: ["REPORTINGHEAD", "REPORTING HEAD", "REPORTING MANAGER", "REPORTING TO", "REPORTS TO", "MANAGER", "RM", "TL", "TEAM LEADER"] },
  directorCode: { label: "Director code", names: ["DIRECTOR CODE"] },
  director: { label: "Director", names: ["DIRECTOR NAME", "DIRECTOR"] },
  designation: { label: "Designation", names: ["DESIGNATION", "ROLE", "POSITION", "JOB TITLE"] },
  department: { label: "Department", names: ["DEPARTMENT", "DEPT", "DEPARTMENT NAME"] },
  location: { label: "Branch", names: ["LOCATION", "BRANCH", "OFFICE", "WORK LOCATION", "BRANCH NAME"] },
  type: { label: "Type", names: ["TYPE", "EMPLOYEE TYPE", "EMP TYPE"] },
  company: { label: "Company", names: ["COMPANY", "COMPANY NAME"] },
  doj: { label: "DOJ", names: ["DOJ", "DATE OF JOINING", "JOINING DATE", "JOINED ON"] },
  gender: { label: "Gender", names: ["GENDER", "SEX"] },
  mobile: { label: "Mobile", names: ["CONTACT NO.", "CONTACT NO", "CONTACT NUMBER", "MOBILE", "MOBILE NO", "MOBILE NUMBER", "PHONE", "PHONE NO", "PHONE NUMBER"] },
  email: { label: "Personal Mail ID", names: ["PERSONAL MAIL ID", "PERSONAL EMAIL", "PERSONAL EMAIL ID", "PERSONAL MAIL", "EMAIL", "EMAIL ID", "MAIL ID", "E-MAIL"] },
  dob: { label: "DOB", names: ["DOB", "DATE OF BIRTH", "BIRTH DATE"] },
  salary: { label: "Salary", names: ["AMOUNT", "SALARY", "MONTHLY SALARY", "GROSS SALARY", "FIXED SALARY", "CTC", "GROSS"] },
  minSalary: { label: "MinSalary", names: ["MINSALARY", "MIN SALARY", "MINIMUM SALARY"] },
  fatherName: { label: "Father's Name", names: ["FATHER'S NAME", "FATHERS NAME", "FATHER NAME", "FATHER"] },
  motherName: { label: "Mother's Name", names: ["MOTHER'S NAME", "MOTHERS NAME", "MOTHER NAME", "MOTHER"] },
  permanentAddress: { label: "Permanent Address", names: ["PERMANENT ADDRESS", "PERM ADDRESS", "PERMANENT ADD"] },
  currentAddress: { label: "Current Address", names: ["CURRENT ADDRESS", "PRESENT ADDRESS", "CORRESPONDENCE ADDRESS", "CURRENT ADD"] },
  pan: { label: "PAN", names: ["PAN NUMBER", "PAN", "PAN NO", "PAN CARD", "PAN CARD NO"] },
  aadhaar: { label: "Aadhaar", names: ["AADHAR NUMBER", "AADHAAR NUMBER", "AADHAAR", "AADHAR", "AADHAR NO", "AADHAAR NO", "AADHAR CARD NO", "AADHAAR CARD NO"] },
  bankName: { label: "Bank Name", names: ["BANK NAME", "BANK"] },
  bankAccount: { label: "BankA/cNo", names: ["BANKA/CNO", "BANK A/C NO", "BANK ACCOUNT", "BANK ACCOUNT NO", "BANK ACCOUNT NUMBER", "ACCOUNT NO", "ACCOUNT NUMBER", "A/C NO"] },
  ifsc: { label: "IFSC", names: ["IFSC", "IFSC CODE"] },
};
type FieldKey = keyof typeof HR_FIELDS;

/** Each field's heading in this file: the first accepted heading that is present. */
export function mapHeaders(headers: string[]): { map: Partial<Record<FieldKey, string>>; mapping: HrMapping } {
  const byLoose = new Map<string, string>();
  for (const h of headers) if (s(h) && !byLoose.has(loose(h))) byLoose.set(loose(h), h);
  const used = new Set<string>();
  const map: Partial<Record<FieldKey, string>> = {};
  for (const [k, f] of Object.entries(HR_FIELDS)) {
    for (const n of f.names) { const h = byLoose.get(loose(n)); if (h && !used.has(h)) { map[k] = h; used.add(h); break; } }
  }
  return {
    map,
    mapping: { fields: Object.entries(HR_FIELDS).map(([k, f]) => ({ field: f.label, header: map[k] ?? "" })), unused: [...byLoose.values()].filter((h) => !used.has(h)) },
  };
}

/** How many headings of a row look like an employee list (used to find the sheet and the heading row). Needs a code (or Name~Code) heading. */
export function headerScore(cells: string[]): number {
  const { map } = mapHeaders(cells);
  return map.code || map.emp ? Object.keys(map).length : 0;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) => {
  const year = y < 100 ? (y > 40 ? 1900 + y : 2000 + y) : y;
  const t = new Date(Date.UTC(year, m - 1, d));
  return year > 1940 && year < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : "";
};
/** yyyy-mm-dd from what HR types: a date cell, 05/04/2024, 5-Apr-24, "5 April 2024". "" = not readable. */
export function hrDate(v: unknown): string {
  const t = s(v);
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2}|\d{4})$/.exec(t);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\- ]([A-Za-z]{3,9})[\-, ]+(\d{2}|\d{4})$/.exec(t);
  if (m) { const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1; return mo ? iso(+m[3], mo, +m[1]) : ""; }
  return "";
}
/** A rupee amount; HR's amount column is formatted as a date in places, so a date is turned back into its number. */
function hrAmount(v: unknown): number | null {
  const t = s(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return Math.round((Date.parse(t.slice(0, 10)) - Date.UTC(1899, 11, 30)) / 86400000);
  const n = Number(t.replace(/[,₹ ]|rs\.?|\/-/gi, ""));
  return t && Number.isFinite(n) && n > 0 ? n : null;
}
const gender = (v: unknown) => (/^f/i.test(s(v)) ? "Female" : /^m/i.test(s(v)) ? "Male" : "");
const mobile = (v: unknown) => { const d = s(v).split(/[\/,&]/)[0].replace(/\D/g, ""); return d.length === 10 || (d.length === 12 && d.startsWith("91")) ? d.slice(-10) : ""; };
const email = (v: unknown) => (/^[^@ ]+@[^@ ]+\.[^@ ]+$/.test(s(v)) ? s(v).toLowerCase() : "");
const pan = (v: unknown) => (/^[A-Z]{5}\d{4}[A-Z]$/.test(s(v).toUpperCase()) ? s(v).toUpperCase() : "");
const aadhaar = (v: unknown) => { const d = s(v).replace(/[ -]/g, ""); return /^\d{12}$/.test(d) ? d : ""; };
const ifsc = (v: unknown) => (/^[A-Z]{4}0[A-Z0-9]{6}$/.test(s(v).toUpperCase()) ? s(v).toUpperCase() : "");
const account = (v: unknown) => { const d = s(v).replace(/[ -]/g, ""); return /^\d{6,20}$/.test(d) ? d : ""; };
/** Status cell: Active / Inactive, Y / N, Working / Left ... ; null = not readable. */
const activeOf = (v: unknown): boolean | null => {
  const t = loose(v);
  if (!t) return null;
  if (/^(active|y|yes|working|current|present|1)$/.test(t)) return true;
  if (/^(inactive|n|no|left|exit|exited|resigned|absconded|terminated|relieved|separated|0)$/.test(t)) return false;
  return null;
};
/** Emp Type values; another value in HR's Type column (e.g. Permanent) is not proposed. */
const TYPES = ["Sales", "Back Office", "CP"];
const cleanCode = (v: unknown) => s(v).toUpperCase().replace(/ /g, "");
const CODE_RE = /^[A-Z]{0,4}\d{2,7}$/;

const isoShow = (d: string | null) => (d ? d.split("-").reverse().join("-") : "");

/** A row reader by field (see HR_FIELDS). */
function reader(row: HrRow, map: Partial<Record<FieldKey, string>>) {
  return (k: FieldKey) => { const h = map[k]; return h === undefined ? "" : (row[h] ?? ""); };
}
/** Code and name of a row: from the code / name columns, or from a "Name~Code" column. */
function idOf(g: ReturnType<typeof reader>) {
  const combo = s(g("emp"));
  const code = cleanCode(g("code")) || cleanCode(combo.split("~")[1]);
  const name = s(g("name")) || s(combo.split("~")[0]);
  return { code, name };
}

interface HrEmp { code: string; name: string; active: boolean; g: ReturnType<typeof reader>; doe: string }

/** Code of a reporting head / director given as a code, as "Name~Code", or as a name (matched to one employee). */
function headCodeOf(code: unknown, given: unknown, names: Map<string, string[]>): string {
  const c = cleanCode(code);
  if (c) return c;
  const t = s(given);
  if (!t) return "";
  if (t.includes("~")) return cleanCode(t.split("~")[1]);
  if (CODE_RE.test(cleanCode(t))) return cleanCode(t);
  const hit = names.get(loose(t)) ?? [];
  return hit.length === 1 ? hit[0] : "";
}

/** A reporting head or director code that no Emp employee carries. */
export interface CodeGap { source: "HR sheet" | "Emp"; code: string; name: string; column: string; missing: string; given: string }

function namesIndex(hrRows: HrRow[], map: Partial<Record<FieldKey, string>>, current: EmpNow[]) {
  const names = new Map<string, string[]>();
  const add = (n: string, c: string) => { if (n && c) names.set(loose(n), [...new Set([...(names.get(loose(n)) ?? []), c])]); };
  for (const r of current) add(r.emp.split("~")[0], cleanCode(r.emp.split("~")[1]));
  for (const row of hrRows) { const { code, name } = idOf(reader(row, map)); add(name, code); }
  return names;
}

/** Active HR rows and working Emp rows whose reporting head / director code is blank (HR only) or not an Emp code. */
export function codeGaps(hrRows: HrRow[], current: (EmpNow & { director?: string | null })[]): CodeGap[] {
  const { map } = mapHeaders([...new Set(hrRows.flatMap((r) => Object.keys(r)))]);
  const known = new Set(current.map((r) => cleanCode(r.emp.split("~")[1])));
  const names = namesIndex(hrRows, map, current);
  const out = new Map<string, CodeGap>();
  const add = (g: CodeGap) => out.set([g.source, g.code, g.column, g.missing].join("|"), g);
  for (const row of hrRows) {
    const g = reader(row, map);
    const { code, name } = idOf(g);
    const act = activeOf(g("status"));
    if (!code || act === false || (act === null && (map.status || hrDate(g("doe"))))) continue;
    for (const [column, codeK, nameK] of [["Reporting head", "headCode", "head"], ["Director", "directorCode", "director"]] as const) {
      if (!map[codeK] && !map[nameK]) continue;
      const missing = headCodeOf(g(codeK), g(nameK), names);
      if (!known.has(missing)) add({ source: "HR sheet", code, name, column, missing: missing || "(blank or not matched)", given: s(g(nameK)) });
    }
  }
  for (const e of current) {
    if (e.changeDateTo !== null) continue;
    const [name, code = ""] = e.emp.split("~");
    for (const [column, value] of [["Reporting head", e.reportingHead], ["Director", e.director]] as const) {
      const [given, missing = ""] = String(value ?? "").split("~");
      if (value && !known.has(cleanCode(missing))) add({ source: "Emp", code, name, column, missing: cleanCode(missing) || "(blank)", given });
    }
  }
  return [...out.values()];
}

/** The pending lists as sheets for the review workbook. */
export function reviewSheets(view: { items: HrItem[]; issues: string[]; gaps: CodeGap[] }): { name: string; rows: string[][] }[] {
  const checks = view.issues.flatMap((line) => {
    const list = /^(Working in \w+ but not in the HR sheet) \(\d+\): (.*)$/.exec(line);
    if (list) return list[2].split(", ").map((e) => [e.split("~")[1] ?? "", e.split("~")[0], list[1]]);
    const m = /^(\S+) (.*?): (.*)$/.exec(line);
    return [m && /\d/.test(m[1]) ? [m[1], m[2], m[3]] : ["", "", line]];
  });
  return [
    { name: "Pending differences", rows: [["Emp Code", "Name", "Field", `Now in ${APP}`, "HR sheet", "Remarks"], ...view.items.map((i) => [i.code, i.name, i.field, i.from, i.to, ""])] },
    { name: "Check with HR", rows: [["Emp Code", "Name", "What to check", "HR reply"], ...checks.map((c) => [...c, ""])] },
    { name: "Head and Director codes", rows: [["Found in", "Emp Code", "Name", "Column", "Code not in Emp", "Name given with it", "HR reply"], ...view.gaps.map((g) => [g.source, g.code, g.name, g.column, g.missing, g.given, ""])] },
  ];
}

export function compareHr(hrRows: HrRow[], current: EmpNow[]): HrComparison {
  const { map, mapping } = mapHeaders([...new Set(hrRows.flatMap((r) => Object.keys(r)))]);
  // a missing column or a wrong sheet would read as everybody having left (or nobody known), so it is refused
  const absent = [!map.code && !map.emp && "Emp Code", !map.name && !map.emp && "Name", !map.headCode && !map.head && "Reporting head (code or name)"].filter(Boolean);
  if (absent.length) throw new Error(`The HR sheet has no column for: ${absent.join(", ")}. Headings found: ${mapping.unused.concat(mapping.fields.filter((f) => f.header).map((f) => f.header)).join(", ")}`);
  const hasStatus = !!map.status, history = !!map.changeFrom;
  const issues: string[] = [];
  if (!hasStatus && !map.doe && !map.changeTo && !map.periodEnd) issues.push("The HR sheet has no Status or exit-date column: everyone in it is taken as working, and no exits are proposed");
  /** Exit date: the closed period's end (history file) or the exit-date column. */
  // our Emp layout fills ChangeDateTo of an open period with a cut-off date (a formula); DOExit/Change is the real end, blank while open
  const endOf = (g: ReturnType<typeof reader>) => (history ? hrDate(map.periodEnd ? g("periodEnd") : g("changeTo")) : "");
  const doeOf = (g: ReturnType<typeof reader>) => endOf(g) || hrDate(g("doe"));
  const rowActive = (g: ReturnType<typeof reader>) => {
    if (endOf(g)) return false; // the latest period is closed: they have left
    const a = activeOf(g("status"));
    return a !== null ? a : hasStatus && !history ? false : !doeOf(g);
  };
  if (hasStatus && !hrRows.some((r) => activeOf(reader(r, map)("status")) === true)) throw new Error(`No Active employee was found in the "${map.status}" column - is this the right file?`);
  const names = namesIndex(hrRows, map, current);
  const byCode = new Map<string, HrEmp[]>();
  for (const row of hrRows) {
    const g = reader(row, map);
    const { code, name } = idOf(g);
    if (!CODE_RE.test(code)) continue;
    const e = { code, name, active: rowActive(g), g, doe: doeOf(g) };
    byCode.set(code, [...(byCode.get(code) ?? []), e]);
  }
  // history file (our Emp layout): keep each employee's latest period only (latest ChangeDateFrom; the last row on a tie)
  if (history) for (const [code, list] of byCode) {
    const at = (e: HrEmp) => hrDate(e.g("changeFrom"));
    byCode.set(code, [list.reduce((a, b) => (at(b) >= at(a) ? b : a))]);
  }
  const mine = new Map(current.map((r) => [cleanCode(codeOf(r.emp)), r]));
  const items: HrItem[] = [];
  let matched = 0, hrActive = 0, oldLeavers = 0;
  const headOf = (g: ReturnType<typeof reader>) => headCodeOf(g("headCode"), g("head"), names);

  for (const [code, list] of byCode) {
    const act = list.filter((e) => e.active);
    if (act.length) hrActive++;
    if (act.length > 1 && new Set(act.map((e) => [title(e.g("designation")), headOf(e.g)].join())).size > 1) {
      issues.push(`${code} ${act[0].name}: ${act.length} Active rows in HR that disagree - nothing proposed`);
      continue;
    }
    // the row that describes them now: the last Active row, else the row with the latest exit date
    const hr = act.at(-1) ?? [...list].sort((a, b) => a.doe.localeCompare(b.doe)).at(-1)!;
    const g = hr.g;
    const cur = mine.get(code);
    const name = cur ? cur.emp.split("~")[0] : hr.name;
    const add = (kind: HrKind, field: string, from: string, to: string, cells: Record<string, unknown>) =>
      items.push({ key: `${code}|${kind === "new" ? "new" : field}|${kind === "new" ? "" : loose(to)}`, kind, code, name, field, from, to, cells });
    const headCode = headOf(g);
    const headGiven = s(g("headCode")) || s(g("head"));
    const head = mine.get(headCode)?.emp ?? (byCode.get(headCode)?.some((e) => e.active) && headCode !== code ? `${byCode.get(headCode)!.find((e) => e.active)!.name}~${headCode}` : "");

    const personal: [string, keyof EmpNow, string, (a: string, b: string) => boolean][] = [
      ["DOJ", "doj", hrDate(g("doj")), (a, b) => a === b],
      ["Gender", "gender", gender(g("gender")), (a, b) => loose(a) === loose(b)],
      ["Mobile", "mobile", mobile(g("mobile")), (a, b) => mobile(a) === b],
      ["Personal Mail ID", "email", email(g("email")), (a, b) => a.toLowerCase() === b],
      ["DOB", "dob", hrDate(g("dob")), (a, b) => a === b],
      ["Salary", "salary", String(hrAmount(g("salary")) ?? ""), (a, b) => hrAmount(a) === Number(b)],
      ["Father's Name", "fatherName", val(g("fatherName")), (a, b) => loose(a) === loose(b)],
      ["Mother's Name", "motherName", val(g("motherName")), (a, b) => loose(a) === loose(b)],
      ["Permanent Address", "permanentAddress", val(g("permanentAddress")), (a, b) => loose(a) === loose(b)],
      ["Current Address", "currentAddress", val(g("currentAddress")), (a, b) => loose(a) === loose(b)],
      ["PAN", "pan", pan(g("pan")), (a, b) => a.toUpperCase() === b],
      ["Aadhaar", "aadhaar", aadhaar(g("aadhaar")), (a, b) => aadhaar(a) === b],
      ["Bank Name", "bankName", val(g("bankName")), (a, b) => loose(a) === loose(b)],
      ["BankA/cNo", "bankAccount", account(g("bankAccount")), (a, b) => account(a) === b],
      ["IFSC", "ifsc", ifsc(g("ifsc")), (a, b) => a.toUpperCase() === b],
      ["MinSalary", "minSalary", String(hrAmount(g("minSalary")) ?? ""), (a, b) => hrAmount(a) === Number(b)],
    ];

    if (!cur) {
      if (!act.length) { oldLeavers++; continue; }
      if (!head) { issues.push(`${code} ${name}: new in HR but the reporting head (${headGiven || "blank"}) is not known`); continue; }
      const cells: Record<string, unknown> = { Name: name, ReportingHead: head, Designation: val(g("designation")), Department: val(g("department")), Branch: /^noida/i.test(s(g("location"))) ? "Noida" : val(g("location")) };
      const typ = TYPES.find((t) => loose(t) === loose(g("type")));
      if (typ) cells.Type = typ;
      if (val(g("company"))) cells.Company = val(g("company"));
      for (const [f, , v] of personal) if (v) cells[f] = v;
      if (!cells.DOJ) { issues.push(`${code} ${name}: new in HR but the DOJ is blank or unreadable`); continue; }
      add("new", "New employee", "", [cells.Designation, `head ${head.split("~")[0]}`, `DOJ ${isoShow(String(cells.DOJ))}`].filter(Boolean).join(", "), cells);
      continue;
    }
    matched++;
    const working = cur.changeDateTo === null;
    if (!act.length) {
      if (!working) continue;
      if (!hr.doe) issues.push(`${code} ${name}: InActive in HR but no exit date - not proposed`);
      else add("exit", "Exit Date", "working", isoShow(hr.doe), { "Exit Date": hr.doe });
      continue;
    }
    if (!working) {
      const doj = hrDate(g("doj"));
      if (doj && doj > cur.changeDateTo!) add("rejoin", "Rejoin", `left ${isoShow(cur.changeDateTo)}`, `rejoined ${isoShow(doj)}`, { "Effective From": doj });
      else issues.push(`${code} ${name}: Active in HR but left ${APP} on ${isoShow(cur.changeDateTo)} and HR shows no later DOJ`);
      continue;
    }
    // history fields; a history file gives the date the change took effect (its latest period's start), when after our current period start
    const hrFrom = history ? hrDate(g("changeFrom")) : "";
    const effFrom = hrFrom && hrFrom > cur.changeDateFrom ? hrFrom : "";
    const change = (field: string, from: string, to: string, cells: Record<string, unknown>) => add("change", field, from, to, effFrom ? { ...cells, "Effective From": effFrom } : cells);
    if (headCode && headCode !== cleanCode(codeOf(cur.reportingHead))) {
      if (head) change("ReportingHead", cur.reportingHead.split("~")[0], head, { ReportingHead: head });
      else issues.push(`${code} ${name}: HR reporting head ${headGiven} is not known`);
    } else if (!headCode && headGiven) issues.push(`${code} ${name}: HR reporting head "${headGiven}" could not be matched to one employee`);
    const des = val(g("designation"));
    if (des && title(des) !== title(cur.designation)) change("Designation", s(cur.designation), des, { Designation: des });
    const dep = val(g("department"));
    if (dep && loose(dep) !== loose(cur.department)) change("Department", s(cur.department), dep, { Department: dep });
    const loc = val(g("location"));
    if (loc && !loose(loc).startsWith(loose(cur.branch) || "-")) change("Branch", s(cur.branch), loc, { Branch: loc });
    const typ = TYPES.find((t) => loose(t) === loose(g("type")));
    if (typ && loose(typ) !== loose(cur.type)) change("Type", s(cur.type), typ, { Type: typ });
    const comp = val(g("company"));
    if (comp && loose(comp) !== loose(cur.company)) change("Company", s(cur.company), comp, { Company: comp });
    // personal fields
    for (const [f, k, v, same] of personal) {
      const have = s(cur[k]);
      if (v && !(have && same(have, v))) add("correct", f, /^(dob|doj)$/.test(k) ? isoShow(have) : have, /^(dob|doj)$/.test(k) ? isoShow(v) : v, { [f]: v });
    }
  }
  const missing = current.filter((r) => r.changeDateTo === null && !byCode.has(cleanCode(codeOf(r.emp))));
  if (missing.length) issues.push(`Working in ${APP} but not in the HR sheet (${missing.length}): ${missing.map((r) => r.emp).join(", ")}`);
  if (oldLeavers) issues.push(`${oldLeavers} employee(s) who have left are in HR but were never in ${APP} - ignored`);
  const order: HrKind[] = ["new", "exit", "rejoin", "change", "correct"];
  items.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.name.localeCompare(b.name));
  return { items, issues, counts: { hrRows: hrRows.length, hrCodes: byCode.size, hrActive, matched }, mapping };
}

export interface HrApplyOptions { effectiveFrom: string; designationAsCorrection: boolean }

/**
 * The ticked line keys split into requests small enough to finish within the server's time limit. New joiners go
 * together first (one may report to another); then corrections, changes, exits, rejoins, `size` employees at a time.
 */
export function hrBatches(items: HrItem[], size = 25): string[][] {
  return (["new", "correct", "change", "exit", "rejoin"] as HrKind[]).flatMap((kind) => {
    const byCode = new Map<string, string[]>();
    for (const i of items) if (i.kind === kind) byCode.set(i.code, [...(byCode.get(i.code) ?? []), i.key]);
    const people = [...byCode.values()];
    if (kind === "new") return people.length ? [people.flat()] : [];
    return Array.from({ length: Math.ceil(people.length / size) }, (_, n) => people.slice(n * size, (n + 1) * size).flat());
  });
}

/** The ticked lines as Emp upload rows, one file per action in the order they must be applied. */
export function hrUploadRows(items: HrItem[], opt: HrApplyOptions): { action: string; rows: Record<string, unknown>[] }[] {
  const action = (i: HrItem) => (i.kind === "change" && opt.designationAsCorrection && (i.field === "Designation" || i.field === "Department") ? "Correct" : { new: "New", correct: "Correct", change: "Change", exit: "Exit", rejoin: "Rejoin" }[i.kind]);
  return ["New", "Correct", "Change", "Exit", "Rejoin"].map((a) => {
    const rows = new Map<string, Record<string, unknown>>();
    for (const i of items) {
      if (action(i) !== a) continue;
      const row = rows.get(i.code) ?? { Action: a, "Emp Code": i.code, ...(a === "Change" ? { "Effective From": opt.effectiveFrom } : {}) };
      rows.set(i.code, Object.assign(row, i.cells));
    }
    return { action: a, rows: [...rows.values()] };
  }).filter((x) => x.rows.length);
}
