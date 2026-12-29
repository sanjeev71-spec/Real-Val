// "Annex Excel": the booking annexure as a one-page card: price, client payments, slabs and revenue, dues, and what the company used TotRecd for.
// Rows must come in as SHOWN (see asShown below).
import ExcelJS from "exceljs";
import { COMPANY } from "./company";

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
  "Director", "BuilderUID", "PaymentPlan", "Area", ...COSTING, "BrokerAmt", "CreditNoteAmt", "RC/RA", "SPD", "ChqAmt", "TotalRecdAmt", "Recd%", "CalcBasis",
  "CSlab", "CSlabType", "CoRev", "DSlab", "DSlabType", "DirectorRevenue", "UnitAdj", "FormRevised", "RecdFromClient", "BuilderDep", "CommRecd", "RecdNOC",
  "CommBilled", "TotRecd", "CoRevRA", "PendDue", "FutDue", "OverRecd",
];
const SUMMED = new Set(["Area", "TotalCostAmt", "BrokerAmt", "CreditNoteAmt", "SPD", "ChqAmt", "TotalRecdAmt", "CoRev", "DirectorRevenue", "UnitAdj", "FormRevised",
  "RecdFromClient", "BuilderDep", "CommRecd", "RecdNOC", "CommBilled", "TotRecd", "CoRevRA", "PendDue", "FutDue", "OverRecd"]);
const RATES = new Set(COSTING.filter((f) => f !== "TotalCostAmt"));
const NUM = "#,##0;-#,##0;0";

/** One Exp line of a booking; the route puts a booking's lines on its row under EXP_LINES. */
export interface ExpLine { head: string | null; mode: string | null; rp: string | null; gross: number | null }
export const EXP_LINES = "__exp";

/** Heads already counted in TotRecd (money received by the company), so not listed again as usage. */
const IN_TOTRECD = new Set(["recd from client", "builder deposit", "cost adjusted", "brokerage recd"]);

/**
 * What the company did with TotRecd: every other head on the booking, as payments less receipts (a negative figure is
 * money that came in under that head). NOC / Billing lines are not money paid or received.
 */
export function usageOf(lines: ExpLine[]) {
  const out = new Map<string, { head: string; used: number }>();
  for (const e of lines) {
    const mode = String(e.mode ?? "").trim().toLowerCase();
    const head = String(e.head ?? "").trim() || "(no head)", key = head.toLowerCase();
    if (mode === "noc" || mode === "billing" || IN_TOTRECD.has(key)) continue;
    const rp = String(e.rp ?? "").trim().toLowerCase(), g = Number(e.gross) || 0;
    // in some modes a Comm Paid line records commission paid out, whichever side it is booked on
    const used = key === "comm paid" && COMPANY.annexCommModes.includes(mode) ? g : rp === "payment" ? g : rp === "receipt" ? -g : 0;
    if (!used) continue;
    const row = out.get(key) ?? { head, used: 0 };
    row.used += used;
    out.set(key, row);
  }
  return [...out.values()].filter((r) => Math.abs(r.used) > 0.005).sort((a, b) => a.head.localeCompare(b.head));
}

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
  if ((field === "CSlab" || field === "DSlab") && all.length === 1) return values.find((v) => text(v) !== "");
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

const NAVY = "FF14304F", BAND = "FFEFF4F6", GREEN = "FF0B6B4F", MINT = "FFE0F2EA", RED = "FFC00000", GREY = "FF5F6B7A", LINE = "FFD5DDE5", WHITE = "FFFFFFFF", BLACK = "FF000000", SHADE = "FFA6A6A6";
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

/** Rupees with Indian grouping (the figure is fixed, so the pattern can follow its size). */
export function inr(v: number, paise = false) {
  const a = Math.abs(v);
  const body = (a >= 1e7 ? "##\\,##\\,##\\,##0" : a >= 1e5 ? "##\\,##\\,##0" : "#,##0") + (paise && a % 1 >= 0.005 ? ".00" : "");
  return `"₹"${body};"− ₹"${body};"–"`;
}
const rupees = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Column width (in Excel's units, one digit of 11pt Calibri) that a piece of text needs. */
const widthOf = (t: string, size = 11, bold = false) => t.length * (size / 11) * (bold ? 1.08 : 1);
/** As shown with rupees and Indian grouping; figures are given room to spare, since Excel shows #### for one that does not fit. */
const figureWidth = (v: number, size: number) => widthOf(`− ₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`, size, true) * 1.08 + 3;

interface Style { strong?: boolean; band?: string; color?: string; big?: boolean; note?: string | (string | undefined)[] }

function addAnnexure(wb: ExcelJS.Workbook, name: string, p: { club: number; ids: string }, value: (field: string) => unknown, lines: ExpLine[]) {
  const ws = wb.addWorksheet(name, {
    views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0, footer: 0 } },
  });
  // two columns, each only as wide as its longest entry
  let wideA = 30, wideB = 14, r = 0;
  const needA = (w: number) => { wideA = Math.max(wideA, Math.min(80, w)); };
  const needB = (w: number) => { wideB = Math.max(wideB, Math.min(30, w)); };
  const font = (o: Partial<ExcelJS.Font> = {}) => ({ name: "Calibri", size: 11, color: { argb: NAVY }, ...o });
  const paint = (row: number, argb: string) => { for (let c = 1; c <= 2; c++) ws.getCell(row, c).fill = fill(argb); };
  const txt = (f: string) => text(value(f));
  const n = (f: string) => num(value(f));
  const area = n("Area");
  const LIGHT = "FF8A96A6";
  const whole = (v: number) => `${v < 0 ? "− " : ""}₹${Math.round(Math.abs(v)).toLocaleString("en-IN")}`;
  /** Particulars, then each remark (the other figure, how it is worked out) in its own brackets in a lighter font. */
  const particulars = (label: string, extras: (string | undefined)[], o: Style): ExcelJS.CellValue => {
    const shown = extras.filter(Boolean);
    if (!shown.length) return label;
    const base = font({ bold: !!(o.strong || o.big), size: o.big ? 13 : 11, color: { argb: o.color ?? NAVY } });
    const light = font({ size: 9, color: { argb: LIGHT } });
    return { richText: [{ text: label, font: base }, ...shown.map((x) => ({ text: `  (${x})`, font: light }))] };
  };
  const perSqft = (v: unknown) => (typeof v === "number" && v && area ? `${whole(v / area)} / sq ft` : "");

  // one heading row: BkgID | Client | Builder | Project | Director, wrapping when it is longer than the two columns
  const heading = [p.ids, txt("Client"), txt("Builder"), txt("Project"), director(value("Director")) && `Director: ${director(value("Director"))}`].filter(Boolean).join("  |  ");
  r++; ws.mergeCells(r, 1, r, 2); paint(r, SHADE); // Excel's "White, Background 1, Darker 35%"
  const top = ws.getCell(r, 1);
  top.value = heading;
  top.font = font({ size: 12, bold: true, italic: true, color: { argb: BLACK } });
  top.alignment = { vertical: "middle", indent: 1, wrapText: true };

  const tiles: [string, string][] = [
    ["Unit No.", txt("UnitNo")], ["Area", n("Area") ? `${n("Area").toLocaleString("en-IN", { maximumFractionDigits: 2 })} sq ft` : ""],
    ["Payment Plan", txt("PaymentPlan")], ["Builder UID", txt("BuilderUID")],
  ];
  // two to a row, each as "Label : value" in one cell
  for (let t = 0; t < tiles.length; t += 2) {
    r++; paint(r, BAND);
    let long = false;
    tiles.slice(t, t + 2).forEach(([label, v], i) => {
      const c = ws.getCell(r, i + 1), shown = v || "–";
      c.value = { richText: [{ text: `${label} : `, font: font({ bold: true, color: { argb: GREY } }) }, { text: shown, font: font({ bold: true }) }] };
      c.alignment = { indent: 1, vertical: "middle", wrapText: true };
      const need = widthOf(`${label} : ${shown}`, 11, true) + 3;
      (i === 0 ? needA : needB)(need);
      long ||= need > (i === 0 ? 80 : 30);
    });
    ws.getRow(r).height = long ? 32 : 19;
  }

  const section = (title: string, head = "Amount") => {
    r++; ws.getRow(r).height = 10;
    r++; ws.getRow(r).height = 22;
    needA(widthOf(title, 13, true) + 2);
    [title, head].forEach((h, i) => {
      const c = ws.getCell(r, i + 1); c.value = h || null;
      c.font = i === 0 ? font({ size: 13, bold: true }) : font({ size: 9, bold: true, color: { argb: GREY } });
      c.alignment = { horizontal: i === 0 ? "left" : "right", vertical: "bottom" };
      c.border = { bottom: { style: "medium", color: { argb: NAVY } } };
    });
  };
  const style = (o: Style, height = 18) => {
    ws.getRow(r).height = o.big ? 28 : height;
    if (o.band) paint(r, o.band);
    for (let c = 1; c <= 2; c++) ws.getCell(r, c).border = { bottom: { style: "hair", color: { argb: LINE } } };
    ws.getCell(r, 1).font = font({ bold: !!(o.strong || o.big), size: o.big ? 13 : 11, color: { argb: o.color ?? NAVY } });
    ws.getCell(r, 1).alignment = { vertical: "middle", indent: 1 };
    ws.getCell(r, 2).font = font({ bold: true, size: o.big ? 15 : 11, color: { argb: o.color ?? NAVY } });
    ws.getCell(r, 2).alignment = { horizontal: "right", vertical: "middle", wrapText: true };
  };
  /** particulars | figure */
  const line = (label: string, v: unknown, o: Style = {}, format?: string, extra?: string) => {
    r++;
    const cell = ws.getCell(r, 2), size = o.big ? 15 : 11;
    cell.value = (v === "" || v === undefined || v === null ? "–" : v) as ExcelJS.CellValue;
    if (typeof v === "number") cell.numFmt = format ?? inr(v);
    if (typeof v === "number") needB(figureWidth(v, size));
    else needB(widthOf(String(cell.value), size, true) + 3);
    const extras = [extra ?? (format ? "" : perSqft(v)), ...[o.note].flat()];
    const labelWidth = widthOf(label, o.big ? 13 : 11, !!(o.strong || o.big)) + extras.reduce((w, x) => w + (x ? widthOf(`  (${x})`, 9) : 0), 0) + 3;
    needA(labelWidth);
    style(o, typeof v === "string" && widthOf(v, size, true) + 3 > 30 ? 15 * Math.ceil((widthOf(v, size, true) + 3) / 30) : 18);
    ws.getCell(r, 1).value = particulars(label, extras, o);
    ws.getCell(r, 1).alignment = { vertical: "middle", indent: 1, wrapText: labelWidth > 80 };
    if (labelWidth > 80) ws.getRow(r).height = 30;
  };
  const rate = (label: string, v: number, o: Style = {}) => line(label, v, o, inr(v, true), area && v ? whole(Math.abs(v) * area) : "");
  const one = !p.club;

  section("Price and charges", "Per sq ft");
  rate("Basic price (BSP)", n("BSPPSF"));
  const discounts: [string, string][] = [
    ["InaugralDiscountPSF", "Inaugural discount"], ["NPVDiscountPSF", "NPV discount"], ["SchemeDiscountPSF", "Scheme discount"], ["FormRevisedPSF", "Form revised"],
    ["AgreementRevisedPSF", "Agreement revised"], ["PaymentPlanDiscountPSF", "Payment plan discount"], ["OnFormDiscountPSF", "On-form discount"],
  ];
  for (const [f, label] of discounts) if (n(f)) rate(`Less: ${label}`, -n(f));
  if (n("NetBSPPSF")) rate("Net basic price", n("NetBSPPSF"), { strong: true });
  for (const [f, label] of [["PLCPSF", "PLC"], ["IFMSPSF", "IFMS"], ["PowerBackupPSF", "Power backup"], ["SinkingFundClubPSF", "Sinking fund / club"], ["OtherChargesPSF", "Other charges"]])
    if (n(f)) rate(`Add: ${label}`, n(f));
  if (n("TotalChargesPSF")) rate("Total charges", n("TotalChargesPSF"), { strong: true });
  // the working already shows the rate; without it (clubbed bookings) the per sq ft figure stands instead
  const working = one && n("Area") && n("TotalCostPSF") ? `${rupees(n("TotalCostPSF"))} × ${n("Area").toLocaleString("en-IN")} sq ft` : undefined;
  line("Total cost amount", n("TotalCostAmt"), { big: true, band: MINT, color: GREEN, note: working }, undefined, working ? "" : undefined);
  line("Broker amount", n("BrokerAmt"), { note: one ? txt("BrokerName") || undefined : undefined });
  line("Client discount", n("CreditNoteAmt"));

  section("Received from client");
  line("SPD", n("SPD"));
  line("Cheque amount", n("ChqAmt"));
  line("Total received from client", n("TotalRecdAmt"), { strong: true, band: BAND });
  line("Received %", n("Recd%"), { note: txt("CalcBasis") ? `Calculated on ${txt("CalcBasis").toUpperCase() === "BSP" ? "basic price" : "total cost"}` : undefined }, "0.00%");

  section("Slabs and revenue");
  /** The slab a revenue is worked out on, as entered: "10% of BSP", "₹17,000 LPHS". */
  const slab = (f: string, typeField: string) => {
    const v = value(f), type = txt(typeField);
    const shown = typeof v !== "number" ? text(v)
      : type.startsWith("%") ? `${Number((v * 100).toFixed(4))}%`
      : `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
    const kind = typeof v === "number" && type.startsWith("%") ? type.slice(1).trim().replace(/^(?=[A-Za-z])(?!of\b)/i, "of ") : type;
    return [shown, kind].filter(Boolean).join(" ") || undefined;
  };
  line("Company revenue (CoRev)", value("CoRev"), { strong: true, band: BAND, note: slab("CSlab", "CSlabType") });
  line("Director revenue", value("DirectorRevenue"), { strong: true, band: BAND, note: [slab("DSlab", "DSlabType"), n("BrokerAmt") || n("CreditNoteAmt") ? "After broker amount and client discount" : undefined] });
  if (n("UnitAdj")) line("Unit adjustment", n("UnitAdj"));
  if (n("FormRevised")) line("Form revised amount", n("FormRevised"));

  section("Company receipts and dues");
  line("Received from client, excl. cheque", n("RecdFromClient"));
  if (n("BuilderDep")) line("Less: Builder deposit", -n("BuilderDep"));
  if (n("CommRecd")) line("Brokerage received", n("CommRecd"));
  if (n("RecdNOC")) line("Received by NOC", n("RecdNOC"));
  if (n("CommBilled")) line("Brokerage billed", n("CommBilled"));
  line("Total received by company (TotRecd)", n("TotRecd"), { strong: true, band: BAND });
  line("Revenue due so far", n("CoRevRA"), { note: txt("RC/RA") ? `As per ${txt("RC/RA")}` : undefined });
  line("Pending due", n("PendDue"), { big: true, band: MINT, color: GREEN });
  line("Future due", n("FutDue"), { strong: true });
  if (n("OverRecd")) line("Over received", n("OverRecd"), { strong: true, color: RED });

  section("Usage of amount received by company");
  const uses = usageOf(lines);
  line("Total received by company (TotRecd)", n("TotRecd"), { strong: true, band: BAND });
  for (const u of uses) line(`${u.used > 0 ? "Less" : "Add"}: ${u.head}`, -u.used);
  const balance = n("TotRecd") - uses.reduce((a, u) => a + u.used, 0);
  line(balance < 0 ? "Paid in excess of amount received" : "Balance in hand", balance, { big: true, band: MINT, color: balance < 0 ? RED : GREEN });
  ws.getColumn(1).width = Math.ceil(wideA);
  ws.getColumn(2).width = Math.ceil(wideB);
  // Excel does not grow a merged row by itself, so the lines the heading needs are worked out from the column widths
  const across = Math.ceil(wideA) + Math.ceil(wideB) - 3;
  ws.getRow(1).height = 6 + 16 * Math.ceil((widthOf(heading, 12, true) * 0.82) / across); // ordinary text is narrower than digits
  ws.pageSetup.printArea = `A1:B${r}`;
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
  const lines = p.rows.flatMap((r) => (r[EXP_LINES] as ExpLine[] | undefined) ?? []);
  // the card's heading fields are listed, not merged, for clubbed bookings
  const shown = (f: string) => (p.club && ["Client", "Project", "Builder", "UnitNo", "FormStatus", "BrokerName"].includes(f) ? joined(p, f) : value(p, f));
  addAnnexure(wb, name, { club: p.club ? p.rows.length : 0, ids: joined(p, "BkgID") }, shown, lines);
  return name;
}

const save = async (wb: ExcelJS.Workbook) => new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);

/** One file: a sheet for each part, with an Index when there is more than one. */
export async function annexWorkbook(rows: Row[], clubIds: readonly string[] = []): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>(["index"]);
  const parts = annexParts(rows, clubIds);
  const index = parts.length > 1 ? wb.addWorksheet("Index", { pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } }) : null;
  const listed = parts.map((p) => [addPart(wb, p, used), p] as const);
  if (index) {
    const head = index.addRow(["Sheet", "BkgID", "Client", "Project", "UnitNo", "FormStatus", ...INDEX_FIELDS]);
    head.font = { bold: true, color: { argb: WHITE } };
    head.eachCell((c) => { c.fill = fill(NAVY); });
    for (const [name, p] of listed) {
      index.addRow([name, ...["BkgID", "Client", "Project", "UnitNo", "FormStatus"].map((f) => joined(p, f)), ...INDEX_FIELDS.map((f) => value(p, f) ?? null)]);
    }
    const total = index.addRow(["TOTAL", "", "", "", "", "", ...INDEX_FIELDS.map((f) => rows.reduce((a, r) => a + num(r[f]), 0))]);
    total.font = { bold: true };
    INDEX_FIELDS.forEach((_, i) => { index.getColumn(7 + i).numFmt = NUM; });
    index.columns.forEach((col) => {
      let wide = 6;
      col.eachCell!((c, row) => { wide = Math.max(wide, typeof c.value === "number" ? Math.round(c.value).toLocaleString("en-US").length * 1.1 + 3 : widthOf(String(c.value ?? ""), 11, row === 1) + 2); });
      col.width = Math.ceil(Math.min(45, wide));
    });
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
