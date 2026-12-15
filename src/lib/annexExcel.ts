// "Annex Excel": the booking annexure (field names down column A, one value column), in the layout used for the Mentis check.
// Rows must come in as SHOWN (see asShown below).
import ExcelJS from "exceljs";

type Row = Record<string, unknown>;

/** BuilderDep and OverRecd are held as negatives; shown as positive amounts, as in the Bkg download. */
export function asShown<T extends Row>(r: T): T {
  const out: Row = { ...r };
  for (const f of ["BuilderDep", "OverRecd"]) {
    const v = r[f];
    if (typeof v === "number") out[f] = v === 0 ? 0 : -v;
  }
  return out as T;
}

const HEADING = ["BkgID", "Client", "Builder", "Project", "UnitNo"];
const COSTING = [
  "BSPPSF", "InaugralDiscountPSF", "NPVDiscountPSF", "SchemeDiscountPSF", "FormRevisedPSF", "AgreementRevisedPSF", "PaymentPlanDiscountPSF",
  "OnFormDiscountPSF", "NetBSPPSF", "PLCPSF", "IFMSPSF", "PowerBackupPSF", "SinkingFundClubPSF", "OtherChargesPSF", "TotalChargesPSF",
  "TotalCostPSF", "TotalCostAmt",
];
export const ANNEX_FIELDS = [
  "Director", "BuilderUID", "PaymentPlan", "Area", ...COSTING, "RC/RA", "SPD", "ChqAmt", "TotalRecdAmt", "Recd%", "CalcBasis", "CSlab",
  "CSlabType", "CoRev", "UnitAdj", "FormRevised", "RecdFromClient", "BuilderDep", "CommBilled", "TotRecd", "PendDue", "FutDue", "OverRecd",
];
const BLANK_ROWS = ["Corrected Area", "Corrected BSPPSF", "Corrected Discount", "Corrected CSlab", "Corrected BuilderDep", "Corrected CommBilled"];
const SUMMED = new Set(["Area", "TotalCostAmt", "SPD", "ChqAmt", "TotalRecdAmt", "CoRev", "UnitAdj", "FormRevised", "RecdFromClient", "BuilderDep", "CommBilled", "TotRecd", "PendDue", "FutDue", "OverRecd"]);
const RATES = new Set(COSTING.filter((f) => f !== "TotalCostAmt"));
const YELLOW = new Set(["CSlab", "CSlabType", "CoRev"]);
const GREEN = new Set(["UnitAdj", "PendDue", "FutDue"]);
const NUM = "#,##0.##;-#,##0.##;0";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const text = (v: unknown) => String(v ?? "").trim();
const distinct = (values: unknown[]) => [...new Set(values.map(text).filter(Boolean))];
const director = (v: unknown) => text(v).split("~")[0].trim();
const blankOrZero = (v: unknown) => v === null || v === undefined || v === "" || v === 0;

/** Recd% of several bookings together: total of the numerators over total of the denominators of the booking formula. */
function combinedRecdPct(rows: Row[]) {
  let top = 0, bottom = 0;
  for (const r of rows) {
    const area = num(r.Area), np = num(r.NPVDiscountPSF), sc = num(r.SchemeDiscountPSF);
    const base = text(r.CalcBasis).toUpperCase() === "BSP" ? num(r.NetBSPPSF) : num(r.TotalCostPSF);
    const den = area * (base + np + sc + num(r.FormRevisedPSF) + num(r.AgreementRevisedPSF));
    if (den === 0) continue;
    top += num(r.TotalRecdAmt) + area * (np + sc);
    bottom += den;
  }
  return bottom === 0 ? 0 : top / bottom;
}

/**
 * One value for several bookings: amounts and Area are added; per-sq-ft rates are averaged by area (adding two rates would
 * mean nothing); Recd% is worked out again; everything else shows the value, or all the different values with " / ".
 */
export function combinedValue(field: string, rows: Row[]): unknown {
  const values = rows.map((r) => r[field]);
  if (SUMMED.has(field)) {
    const numbers = values.filter((v): v is number => typeof v === "number");
    if (numbers.length) return numbers.reduce((a, b) => a + b, 0);
    return distinct(values).join(" / ") || null;
  }
  if (field === "Recd%") return combinedRecdPct(rows);
  if (RATES.has(field)) {
    if (values.every((v) => num(v) === num(values[0]))) return values[0];
    const area = rows.reduce((a, r) => a + num(r.Area), 0);
    return area === 0 ? null : rows.reduce((a, r) => a + num(r[field]) * num(r.Area), 0) / area;
  }
  const all = distinct(field === "Director" ? values.map(director) : values);
  if (field === "CSlab" && all.length === 1) return values.find((v) => text(v) !== "");
  return all.join(" / ") || null;
}

function sheetName(wanted: string, used: Set<string>) {
  const clean = wanted.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").replace(/^'+|'+$/g, "").trim() || "Annexure";
  let name = clean.slice(0, 31).trim();
  for (let i = 2; used.has(name.toLowerCase()) || name.toLowerCase() === "history"; i++) {
    const suffix = ` ${i}`;
    name = clean.slice(0, 31 - suffix.length).trim() + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

function addAnnexure(wb: ExcelJS.Workbook, name: string, heading: string, note: string | null, value: (field: string) => unknown) {
  const ws = wb.addWorksheet(name, { pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 1 } });
  ws.getColumn(1).width = 44;
  ws.getColumn(2).width = 26;
  const title = ws.addRow([heading]);
  title.font = { bold: true, size: 12 };
  if (note) ws.addRow([note]).font = { italic: true, size: 9 };
  const percentSlab = text(value("CSlabType")).startsWith("%");
  for (const field of ANNEX_FIELDS) {
    const raw = field === "Director" ? director(value(field)) : value(field);
    if (field === "CSlabType" && text(raw) === "") continue; // the slab is written in words in CSlab
    if (COSTING.includes(field) && blankOrZero(raw)) continue; // costing rows that are blank or nil are left out
    const row = ws.addRow([field, raw === "" || raw === undefined ? null : raw]);
    const cell = row.getCell(2);
    cell.alignment = { horizontal: "right", wrapText: typeof raw === "string" };
    if (typeof raw === "number") cell.numFmt = field === "Recd%" || (field === "CSlab" && percentSlab) ? "0.00%" : NUM;
    const fill = YELLOW.has(field) ? "FFFFFF00" : GREEN.has(field) ? "FFC6EFCE" : null;
    if (fill) for (const c of [1, 2]) row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    if (field === "OverRecd") for (const c of [1, 2]) row.getCell(c).font = { bold: true, color: { argb: "FFFF0000" } };
  }
  for (const label of BLANK_ROWS) ws.addRow([label, null]);
  ws.eachRow((row, i) => {
    if (i === 1 || (note && i === 2)) return;
    for (const c of [1, 2]) row.getCell(c).border = { bottom: { style: "hair", color: { argb: "FFBFBFBF" } } };
  });
}

const INDEX_FIELDS = ["TotalCostAmt", "TotalRecdAmt", "CoRev", "TotRecd", "PendDue", "FutDue", "OverRecd"];

/** One annexure column: a single booking, or the clubbed bookings added together. */
interface Part { rows: Row[]; club: boolean }

/** The clubbed bookings (if two or more) make one part, placed first; every other booking is a part of its own. */
export function annexParts(rows: Row[], clubIds: readonly string[] = []): Part[] {
  const club = new Set(clubIds);
  const clubbed = rows.filter((r) => club.has(text(r.BkgID)));
  const single = (r: Row): Part => ({ rows: [r], club: false });
  if (clubbed.length < 2) return rows.map(single);
  return [{ rows: clubbed, club: true }, ...rows.filter((r) => !club.has(text(r.BkgID))).map(single)];
}

const value = (p: Part, field: string) => (p.club ? combinedValue(field, p.rows) : p.rows[0][field]);
const joined = (p: Part, field: string) => distinct(p.rows.map((r) => r[field])).join(field === "BkgID" ? " + " : " / ");

function addPart(wb: ExcelJS.Workbook, p: Part, used: Set<string>): string {
  const name = sheetName(p.club ? "Clubbed" : text(p.rows[0].Client) || text(p.rows[0].BkgID), used);
  const heading = HEADING.map((f) => joined(p, f)).join("~");
  const note = p.club ? `Clubbed figures of ${p.rows.length} bookings: amounts and Area added, per-sq-ft rates averaged by area.` : null;
  addAnnexure(wb, name, heading, note, (f) => value(p, f));
  if (p.club) {
    const ws = wb.getWorksheet(name)!;
    ws.mergeCells("A1:B1");
    ws.getCell("A1").alignment = { wrapText: true, vertical: "top" };
    ws.getRow(1).height = 16 * Math.max(1, Math.ceil(heading.length / 62));
  }
  return name;
}

const save = async (wb: ExcelJS.Workbook) => new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);

/** One file: a sheet for each part, with an Index when there is more than one. */
export async function annexWorkbook(rows: Row[], clubIds: readonly string[] = []): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>(["index"]);
  const parts = annexParts(rows, clubIds);
  const index = parts.length > 1 ? wb.addWorksheet("Index") : null;
  const listed = parts.map((p) => [addPart(wb, p, used), p] as const);
  if (index) {
    const head = index.addRow(["Sheet", "BkgID", "Client", "Project", "UnitNo", "FormStatus", ...INDEX_FIELDS]);
    head.font = { bold: true };
    head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D9D9" } }; });
    for (const [name, p] of listed) {
      index.addRow([name, ...["BkgID", "Client", "Project", "UnitNo", "FormStatus"].map((f) => joined(p, f)), ...INDEX_FIELDS.map((f) => value(p, f) ?? null)]);
    }
    const total = index.addRow(["TOTAL", "", "", "", "", "", ...INDEX_FIELDS.map((f) => rows.reduce((a, r) => a + num(r[f]), 0))]);
    total.font = { bold: true };
    [26, 12, 28, 22, 10, 11, ...INDEX_FIELDS.map(() => 15)].forEach((w, i) => { index.getColumn(i + 1).width = w; });
    INDEX_FIELDS.forEach((_, i) => { index.getColumn(7 + i).numFmt = NUM; });
  }
  return save(wb);
}

const fileSafe = (v: string) => v.replace(/[^\w .+&()-]/g, " ").replace(/\s+/g, " ").trim();

/** Client Name~Project~BkgID; a clubbed file lists every name, project and ID with " + ". */
function fileName(p: Part): string {
  const part = (field: string) => fileSafe(distinct(p.rows.map((r) => r[field])).map(fileSafe).join(" + "));
  const ids = part("BkgID");
  const shortIds = ids.length <= 120 ? ids : `${p.rows.length} bookings`; // keeps the name within what Windows can save
  return [part("Client").slice(0, 60).trim(), part("Project").slice(0, 40).trim(), shortIds].filter(Boolean).join("~");
}

/** Separate files: one workbook for each part (the clubbed bookings are one file). */
export async function annexFiles(rows: Row[], clubIds: readonly string[] = []): Promise<{ name: string; data: Uint8Array }[]> {
  const out: { name: string; data: Uint8Array }[] = [];
  for (const p of annexParts(rows, clubIds)) {
    const wb = new ExcelJS.Workbook();
    addPart(wb, p, new Set());
    out.push({ name: `${fileName(p)}.xlsx`, data: await save(wb) });
  }
  return out;
}
