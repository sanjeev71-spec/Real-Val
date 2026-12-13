// Individual P&L pack for one Director: 4 sheets (P&L summary TL-wise, Bkg Data, Exp Data, Employee Data) as an .xlsx.
import ExcelJS from "exceljs";
import { computeTlSummary, serialOf, yearOf, type PnlData } from "./calc/pnl";
import { BKG_DOWNLOAD_ORDER, BKG_INPUT_KEYS, NUMBER_KEYS, colName } from "./fields";
import { CALC_COLOUR, EXP_FILL_COLS, FILL_COLOUR } from "./expLayout";
import { codeOf, isoToSerial, num } from "./calc/excel";
import type { BookingRow } from "./calc/booking";
import type { employeesWithCalc } from "./data";
import { COMPANY, FF_LABEL, SEAT_CHARGED, ffOf } from "./company";
import { addEmpActionList } from "./empActionList";

type ExpRowAny = Record<string, unknown>;
type EmpRows = Awaited<ReturnType<typeof employeesWithCalc>>;

export interface PackInput {
  director: string; // Name~Code
  bkgFrom: string; bkgTo: string; expFrom: string; expTo: string; // yyyy-mm-dd
  pnl: PnlData;
  bookings: BookingRow[];
  exps: ExpRowAny[];
  emps: EmpRows;
  storedExp?: Map<number, { emp: string | null; project: string | null }>;
}

const NUM = '#,##0;(#,##0);"-"';
const HDR = "FF1F4E79";
const SOLD = new Set(["live", "not live", "matured"]);
const sameCode = (a: unknown, code: string) => code !== "" && codeOf(String(a ?? "")).toLowerCase() === code.toLowerCase();
const dmy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const asDate = (v: unknown): Date | string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(`${v.slice(0, 10)}T00:00:00Z`) : (v as string) ?? "");

function header(ws: ExcelJS.Worksheet, row: number, cols: string[]) {
  const r = ws.getRow(row);
  cols.forEach((c, i) => {
    const cell = r.getCell(i + 1);
    cell.value = c;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HDR } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  });
}
const title = (ws: ExcelJS.Worksheet, lines: string[]) => lines.forEach((l, i) => { const c = ws.getCell(i + 1, 1); c.value = l; if (i === 0) c.font = { bold: true, size: 14 }; });

const isSold = (b: BookingRow) => SOLD.has(String(b.FormStatus ?? "").trim().toLowerCase());
/** Broker and Client Discount (CD) of a booking: Amount, Due = Amount x RA%, Paid (Exp), Pending Due = Due - Paid, Pending Not Due = Amount - Due. */
export interface BcFigures { bAmt: number; bDue: number; bPaid: number; bPendDue: number; bPendNotDue: number; cAmt: number; cDue: number; cPaid: number; cPendDue: number; cPendNotDue: number }
export const BC_KEYS: (keyof BcFigures)[] = ["bAmt", "bDue", "bPaid", "bPendDue", "bPendNotDue", "cAmt", "cDue", "cPaid", "cPendDue", "cPendNotDue"];
export const BC_LABELS: Record<keyof BcFigures, string> = {
  bAmt: "Broker Amount", bDue: "Broker Due (Broker Amt x RA%)", bPaid: "Broker Paid (from Exp)", bPendDue: "Broker Pending Due", bPendNotDue: "Broker Pending Not Due",
  cAmt: "Client Discount", cDue: "CD Due (CD x RA%)", cPaid: "CD Paid (from Exp)", cPendDue: "CD Pending Due", cPendNotDue: "CD Pending Not Due",
};
export const CD_HEAD = "Client Discount";
/** Paid against each booking (Payment - Receipt by BkgID, upper case) under the broker Exp Head and the Client Discount head, ValueDate up to `upTo` (serial). */
export interface BcPaid { broker: Map<string, number>; cd: Map<string, number> }
export function paidAgainstBookings(exps: Record<string, unknown>[], upTo: number): BcPaid {
  const out: BcPaid = { broker: new Map(), cd: new Map() };
  const bh = COMPANY.brokerHead.toLowerCase(), ch = CD_HEAD.toLowerCase();
  for (const e of exps) {
    const h = String(e.Head ?? "").trim().toLowerCase();
    const m = h === bh ? out.broker : h === ch ? out.cd : null;
    const id = String(e.BkgID ?? "").trim().toUpperCase();
    const d = isoToSerial(e.ValueDate as string);
    if (!m || !id || d === null || d > upTo) continue;
    const g = num(e.Gross as number), rp = String(e["R/P"] ?? "");
    m.set(id, (m.get(id) ?? 0) + (rp === "Payment" ? g : rp === "Receipt" ? -g : 0));
  }
  return out;
}
const ZERO_BC: BcFigures = { bAmt: 0, bDue: 0, bPaid: 0, bPendDue: 0, bPendNotDue: 0, cAmt: 0, cDue: 0, cPaid: 0, cPendDue: 0, cPendNotDue: 0 };
function bcOf(b: BookingRow, paid: BcPaid | undefined): BcFigures {
  const ra = num(b["RA%"]), id = String(b.BkgID ?? "").trim().toUpperCase();
  const bAmt = num(b.BrokerAmt), cAmt = num(b.CreditNoteAmt);
  const bDue = Math.round(bAmt * ra), cDue = Math.round(cAmt * ra);
  const bPaid = paid?.broker.get(id) ?? 0, cPaid = paid?.cd.get(id) ?? 0;
  return { bAmt, bDue, bPaid, bPendDue: bDue - bPaid, bPendNotDue: bAmt - bDue, cAmt, cDue, cPaid, cPendDue: cDue - cPaid, cPendNotDue: cAmt - cDue };
}

export interface Det { b: BookingRow; chain: boolean; override: boolean; sold: boolean; rev: number; sharing: number; share: number; shareRA: number; ovShare: number; ovRA: number; revRA: number; bc: BcFigures }

/** The bookings of the booking period where the Director is in the revenue-share chain (Chain) or is the override employee (Override).
 *  DirectorRevenue + Incentives = DirectorRevenue + DirectorSplRevenue + SpinToWin + IncentiveRV
 *  ShareAmt = DirectorRevenue x Director Sharing + DirectorSplRevenue + SpinToWin + IncentiveRV ; ShareAmt x RA% = ShareAmt x RA%
 *  Override_Share / Override_Share x RA are added on top.
 *  Broker / Client Discount figures (bc) count on the Director's chain bookings only (zero on an override-only booking). */
export function bookingDetail(bookings: BookingRow[], director: string, bf: number, bt: number, paid?: BcPaid): Det[] {
  const dc = codeOf(director);
  return bookings
    .filter((b) => { const m = isoToSerial(b.BkgMonth as string); return m !== null && m >= bf && m <= bt; })
    .map((b) => {
      const chain = [0, 1, 2, 3, 4].some((k) => sameCode(b[`L${k}_Emp`], dc));
      const override = sameCode(b.Override_Emp, dc);
      const ra = num(b["RA%"]);
      let sharing = 0;
      for (let k = 0; k < 5; k++) if (sameCode(b[`L${k}_Emp`], dc)) sharing += num(b[`L${k}_Share%`]);
      const inc = num(b.DirectorSplRevenue) + num(b.SpinToWin) + num(b.IncentiveRV);
      const rev = chain ? num(b.DirectorRevenue) + inc : 0;
      const share = chain ? Math.round(num(b.DirectorRevenue) * sharing + inc) : 0;
      const ovShare = override ? num(b.Override_Share) : 0;
      return { b, chain, override, sold: isSold(b), rev, sharing, share, shareRA: Math.round(share * ra), ovShare, ovRA: override ? num(b.Override_SharexRA) : 0, revRA: chain ? num(b.DirectorRevenue) * ra : 0, bc: chain ? bcOf(b, paid) : ZERO_BC };
    })
    .filter((d) => d.chain || d.override)
    .sort((x, y) => String(x.b.BkgMonth).localeCompare(String(y.b.BkgMonth)));
}

export async function buildDirectorPack(inp: PackInput): Promise<Buffer> {
  const dc = codeOf(inp.director);
  const bf = isoToSerial(inp.bkgFrom)!, bt = isoToSerial(inp.bkgTo)!;
  const ef = isoToSerial(inp.expFrom)!, et = isoToSerial(inp.expTo)!;
  const wb = new ExcelJS.Workbook();
  const periods = [`Booking Period ${dmy(inp.bkgFrom)} to ${dmy(inp.bkgTo)}`, `Exp Period ${dmy(inp.expFrom)} to ${dmy(inp.expTo)}`];

  // ---- Bkg detail first: the summary is tied to it
  // Per booking where this Director is in the revenue-share chain (Basis "Chain") or is the override employee (Basis "Override"):
  //   DirectorRevenue + Incentives = DirectorRevenue + DirectorSplRevenue + SpinToWin + IncentiveTRPL
  //   ShareAmt = DirectorRevenue x Director Sharing + DirectorSplRevenue + SpinToWin + IncentiveTRPL ; ShareAmt x RA% = ShareAmt x RA%
  //   Override_Share / Override_Share x RA are added on top.
  const lowest = (b: BookingRow) => { for (let k = 0; k < 5; k++) { const e = String(b[`L${k}_Emp`] ?? ""); if (e) return codeOf(e).toLowerCase(); } return ""; };
  const det = bookingDetail(inp.bookings, inp.director, bf, bt, paidAgainstBookings(inp.exps, et));
  const live = det.filter((d) => d.sold);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const sumOf = (f: (d: Det) => number) => live.reduce((s, d) => s + f(d), 0);

  // ---- 1. P&L summary: Total | TL-wise | Year-wise (one blank column between the three blocks). TLs whose rows are all zero are left out.
  // bookings follow the booking period, expenses and seat cost the exp period: compute the two halves separately
  const sb = computeTlSummary(inp.pnl, inp.director, bf, bt);
  const se = computeTlSummary(inp.pnl, inp.director, ef, et);
  const ws1 = wb.addWorksheet("P&L Summary");
  title(ws1, [`P&L Summary TL-wise and year-wise - ${inp.director}`, ...periods, `Bookings counted: Live and Not Live only. ShareAmt and ShareAmt x RA% include the Override share. Broker / CD Paid = Exp Heads "${COMPANY.brokerHead}" / "${CD_HEAD}" against the booking up to the end of the exp period; Due = Amount x RA%. TLs with nothing in any row are not shown.`]);
  // the TL columns of the two runs can differ (team in a different window): align on code
  const codes = [...new Set([...sb.cols, ...se.cols].map((c) => c.code))];
  const nameOf = new Map([...se.cols, ...sb.cols].map((c) => [c.code, c.name]));
  const at = (s: ReturnType<typeof computeTlSummary>, arr: number[]) => codes.map((c) => { const i = s.cols.findIndex((x) => x.code === c); return i < 0 ? 0 : arr[i]; });
  // revenue per TL: each booking's DirectorRevenue + Incentives sits with the TL at the bottom of its chain
  const revInc = codes.map((c) => live.reduce((s, d) => (d.chain && lowest(d.b) === c.toLowerCase() ? s + d.rev : s), 0));
  const share = at(sb, sb.share), shareRA = at(sb, sb.shareRA);
  // broker / client discount per TL: like revenue, each booking sits with the TL at the bottom of its chain
  const bcTl = Object.fromEntries(BC_KEYS.map((k) => [k, codes.map((c) => live.reduce((s, d) => (d.chain && lowest(d.b) === c.toLowerCase() ? s + d.bc[k] : s), 0))])) as Record<keyof BcFigures, number[]>;
  // the detail rounds ShareAmt per booking; keep the summary equal to it to the rupee by settling the rounding on the Director's own column
  const own = codes.indexOf(dc.toLowerCase());
  const settle = (arr: number[], target: number) => { const d = Math.round(target) - Math.round(sum(arr)); if (own >= 0 && Math.abs(d) <= 100) arr[own] += d; };
  settle(share, sumOf((d) => d.share + d.ovShare));
  settle(shareRA, sumOf((d) => d.shareRA + d.ovRA));
  const heads = se.heads;
  const exp: Record<string, number[]> = Object.fromEntries(heads.map((h) => [h, at(se, se.exp[h])]));
  const expTotal = codes.map((_, i) => heads.reduce((s, h) => s + exp[h][i], 0));
  const ff = codes.map((_, i) => ffOf(revInc[i], share[i], expTotal[i]));
  const pl = codes.map((_, i) => shareRA[i] - expTotal[i]);

  // year-wise: bookings by the calendar year of BkgMonth (ties to Bkg Data), expenses and seat cost by the part of the exp period in that year
  const years: number[] = [];
  for (let y = yearOf(Math.min(bf, ef)); y <= yearOf(Math.max(bt, et)); y++) years.push(y);
  const yr = years.map((y) => {
    const dy = live.filter((d) => yearOf(isoToSerial(d.b.BkgMonth as string) ?? bf) === y);
    const f = Math.max(ef, serialOf(y, 1, 1)), t = Math.min(et, serialOf(y, 12, 31));
    const sy = f <= t ? computeTlSummary(inp.pnl, inp.director, f, t) : null;
    const eh: Record<string, number> = Object.fromEntries(heads.map((h) => [h, sy?.total.exp[h] ?? 0]));
    const expT = sy ? sy.total.expTotal : 0;
    const sh = dy.reduce((s, d) => s + d.share + d.ovShare, 0), sr = dy.reduce((s, d) => s + d.shareRA + d.ovRA, 0);
    const bc = Object.fromEntries(BC_KEYS.map((k) => [k, dy.reduce((s, d) => s + d.bc[k], 0)])) as Record<keyof BcFigures, number>;
    return { revInc: dy.reduce((s, d) => s + d.rev, 0), share: sh, shareRA: sr, expTotal: expT, ff: ffOf(dy.reduce((s, d) => s + d.rev, 0), sh, expT), pl: sr - expT, eh, bc };
  });

  const lines: { label: string; vals: number[]; ys: number[]; bold: boolean }[] = [
    { label: FF_LABEL, vals: ff, ys: yr.map((x) => x.ff), bold: true },
    { label: "P&L (RA - Paid Exp)", vals: pl, ys: yr.map((x) => x.pl), bold: true },
    { label: "DirectorRevenue + Incentives", vals: revInc, ys: yr.map((x) => x.revInc), bold: false },
    { label: "ShareAmt", vals: share, ys: yr.map((x) => x.share), bold: false },
    { label: "ShareAmt x RA%", vals: shareRA, ys: yr.map((x) => x.shareRA), bold: false },
    ...BC_KEYS.map((k) => ({ label: BC_LABELS[k], vals: bcTl[k], ys: yr.map((x) => x.bc[k]), bold: k === "bAmt" || k === "cAmt" })),
    { label: "Expense summary - TL wise", vals: expTotal, ys: yr.map((x) => x.expTotal), bold: true },
    ...heads.map((h) => ({ label: h, vals: exp[h], ys: yr.map((x) => x.eh[h]), bold: false })),
  ];
  const keep = codes.map((_, i) => lines.some((l) => Math.round(l.vals[i]) !== 0));
  const tl = codes.map((c, i) => ({ i, name: (nameOf.get(c) ?? c).split("~")[0] })).filter((x) => keep[x.i]);
  const nTl = tl.length, tlStart = 4, yStart = tlStart + nTl + 1; // A label, B Total, C gap, TL columns, gap, years
  header(ws1, 6, ["", "Total", "", ...tl.map((x) => x.name), "", ...years.map(String)]);
  for (const c of [3, yStart - 1]) ws1.getCell(6, c).fill = { type: "pattern", pattern: "none" };
  ws1.getCell(5, tlStart).value = "TL-wise"; ws1.getCell(5, yStart).value = "Year-wise (calendar year)";
  ws1.getCell(5, tlStart).font = { bold: true }; ws1.getCell(5, yStart).font = { bold: true };
  // section rows: a blank row above each, and a light highlight across the figures (not the gap columns)
  const SECTION = new Set(["DirectorRevenue + Incentives", "Broker Amount", "Client Discount", "Expense summary - TL wise"]);
  const lastCol = yStart + years.length - 1;
  for (const l of lines) {
    if (SECTION.has(l.label)) ws1.addRow([]);
    const r = ws1.addRow([l.label, Math.round(sum(l.vals)), null, ...tl.map((x) => Math.round(l.vals[x.i])), null, ...l.ys.map(Math.round)]);
    if (l.bold) r.font = { bold: true };
    r.eachCell((c, i) => { if (i > 1) c.numFmt = NUM; });
    if (SECTION.has(l.label))
      for (let c = 1; c <= lastCol; c++) if (c !== 3 && c !== yStart - 1) r.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } };
  }
  ws1.getColumn(1).width = 34; ws1.getColumn(2).width = 16; ws1.getColumn(3).width = 3; ws1.getColumn(yStart - 1).width = 3;
  for (let c = tlStart; c < yStart - 1; c++) ws1.getColumn(c).width = 16;
  for (let c = yStart; c < yStart + years.length; c++) ws1.getColumn(c).width = 16;
  ws1.views = [{ state: "frozen", xSplit: 2, ySplit: 6 }];

  // ---- 2. Bkg data: heading in row 1 so the sheet can be uploaded as it is (Upload Bkg / the Bkg + Exp + Emp file).
  // Green headings = typed columns the upload reads; grey = calculated, ignored on upload (same colours as the Bkg download).
  // Comm Paid per booking = Expenses - Income of the Exp rows with Head "Comm Paid" (the sum of their SignedGross, sign flipped to show paid as positive).
  const commPaid = new Map<string, number>();
  for (const e of inp.exps) {
    if (String(e.Head ?? "").trim().toLowerCase() !== "comm paid") continue;
    const id = String(e.BkgID ?? "").trim().toUpperCase();
    if (!id) continue;
    const g = num(e.Gross as number), rp = String(e["R/P"] ?? "");
    commPaid.set(id, (commPaid.get(id) ?? 0) + (rp === "Payment" ? g : rp === "Receipt" ? -g : 0));
  }
  const ws2 = wb.addWorksheet("Bkg Data");
  const typedKeys = new Set(BKG_INPUT_KEYS);
  // [key, header]: a real Bkg key is read by the upload when typed (green); the rest are pack calculations (grey)
  const K = (k: string): [string, string] => [k, colName(k)];
  const cols: [string, string][] = [
    K("BkgMonth"), K("BkgID"), K("Emp"), K("Client"), K("Project"), K("FormStatus"), K("PaymentPlan"), K("Area"),
    K("BSPPSF"), K("InaugralDiscountPSF"), K("NPVDiscountPSF"), K("SchemeDiscountPSF"), K("FormRevisedPSF"), K("AgreementRevisedPSF"), K("PaymentPlanDiscountPSF"), K("OnFormDiscountPSF"),
    K("NetBSPPSF"), K("PLCPSF"), K("IFMSPSF"), K("PowerBackupPSF"), K("SinkingFundClubPSF"), K("OtherChargesPSF"), K("TotalChargesPSF"), K("TotalCostPSF"), K("TotalCostAmt"), K("GST"), K("TCWithGST"),
    K("RC/RA"), K("SPD"), K("ChqAmt"), K("Recd%"), K("DSlab"), K("DirectorRevenue"), K("DirectorSplRevenue"), K("SpinToWin"), K("IncentivePOC"), K("IncentiveRV"), K("IncentiveBuilder"),
    ["p:rev", "DirectorRevenue + Incentives"], ["p:revRA", "Director Revenue RA"], ["p:sharing", "Director Sharing"], ["p:share", "Director Share"], ["p:shareRA", "Director Share RA"],
    ["p:ov", "Override_Share"], ["p:ovRA", "Override_Share RA"], ["p:tot", "Total Share (incl. Override)"], ["p:totRA", "Total Share RA (incl. Override)"],
    K("BrokerAmt"), K("CreditNoteAmt"),
    ...BC_KEYS.filter((k) => k !== "bAmt" && k !== "cAmt").map((k): [string, string] => [`p:${k}`, BC_LABELS[k]]),
    ["p:comm", "Comm Paid"], ["p:basis", "Basis"],
  ];
  // the Bkg columns in the order of the Bkg download (Project before Client ...); the pack's own columns stay at the end in their order
  const pos = (k: string) => (k.startsWith("p:") ? 10_000 : BKG_DOWNLOAD_ORDER.indexOf(k));
  cols.sort((a, b) => pos(a[0]) - pos(b[0]) || cols.indexOf(a) - cols.indexOf(b));
  const keys = cols.map((c) => c[0]);
  const hdr2 = ws2.getRow(1);
  cols.forEach(([k, h], i) => {
    const cell = hdr2.getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: typedKeys.has(k) ? FILL_COLOUR : CALC_COLOUR } };
  });
  const TEXT = new Set(["BkgID", "Emp", "Client", "Project", "FormStatus", "PaymentPlan", "RC/RA", "p:basis"]);
  const SUMKEYS = new Set(["TotalCostAmt", "GST", "TCWithGST", "SPD", "ChqAmt", "DSlab", "DirectorRevenue", "DirectorSplRevenue", "SpinToWin", "IncentivePOC", "IncentiveRV", "IncentiveBuilder",
    "p:rev", "p:revRA", "p:share", "p:shareRA", "p:ov", "p:ovRA", "p:tot", "p:totRA", "p:comm", "BrokerAmt", "CreditNoteAmt", ...BC_KEYS.map((k) => `p:${k}`)]);
  const CHAINONLY = new Set(["BrokerAmt", "CreditNoteAmt", "TotalCostAmt", "GST", "TCWithGST", "DirectorRevenue", "DirectorSplRevenue", "SpinToWin", "IncentivePOC", "IncentiveRV", "IncentiveBuilder"]);
  const totals: Record<string, number> = {};
  for (const d of det) {
    const b = d.b;
    const c = d.chain;
    const p: Record<string, string | number | null> = {
      "p:rev": c ? d.rev : null, "p:revRA": c ? d.revRA : null, "p:sharing": c ? d.sharing : null, "p:share": c ? d.share : null, "p:shareRA": c ? d.shareRA : null,
      "p:ov": d.ovShare, "p:ovRA": d.ovRA, "p:tot": d.share + d.ovShare, "p:totRA": d.shareRA + d.ovRA,
      "p:comm": commPaid.get(String(b.BkgID ?? "").trim().toUpperCase()) ?? 0,
      "p:basis": c && d.override ? "Chain + Override" : c ? "Chain" : "Override",
      ...Object.fromEntries(BC_KEYS.map((k) => [`p:${k}`, c ? d.bc[k] : null])),
    };
    const vals = keys.map((k): string | number | Date | null => {
      if (k.startsWith("p:")) return p[k];
      if (k === "BkgMonth") return asDate(b.BkgMonth) as Date | string;
      if (CHAINONLY.has(k) && !c) return null;
      if (TEXT.has(k)) return String(b[k] ?? "");
      const v = b[k];
      if (v === null || v === undefined || v === "") return null;
      // some typed number columns hold text on old bookings (e.g. DSlab): keep it as it is so an upload shows no change
      if (typeof v === "number") return v;
      if (k === "Recd%" || NUMBER_KEYS.has(k)) { const n = Number(String(v).replace(/[,\s₹]/g, "")); return Number.isFinite(n) ? n : String(v); }
      return String(v);
    });
    if (d.sold) keys.forEach((k, i) => { const v = vals[i]; if (SUMKEYS.has(k) && typeof v === "number") totals[k] = (totals[k] ?? 0) + v; });
    const r = ws2.addRow(vals);
    keys.forEach((k, i) => {
      const cell = r.getCell(i + 1);
      if (k === "BkgMonth") cell.numFmt = "mmm-yyyy";
      else if (k === "Recd%" || k === "p:sharing") cell.numFmt = "0.0%";
      else if (k === "Area") cell.numFmt = "#,##0.00";
      else if (!TEXT.has(k)) cell.numFmt = NUM;
    });
  }
  const tr = ws2.addRow(keys.map((k, i) => (i === 0 ? "Total (Live + Not Live only)" : SUMKEYS.has(k) ? Math.round(totals[k] ?? 0) : "")));
  tr.font = { bold: true };
  tr.eachCell((c, i) => { c.border = { top: { style: "thin" } }; if (i > 1) c.numFmt = NUM; });
  keys.forEach((k, i) => (ws2.getColumn(i + 1).width = k === "BkgMonth" || k === "BkgID" ? 12 : k === "Emp" ? 26 : k === "Client" || k === "Project" ? 28 : k === "p:basis" ? 18 : 14));
  ws2.views = [{ state: "frozen", xSplit: keys.indexOf("Client") + 1, ySplit: 1 }]; // frozen up to Client
  ws2.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: keys.length } };

  // ---- 3. Exp data (ExpType Expense only, this Director, ValueDate in the exp period). Heading in row 1 so it uploads as it is
  // (green = typed, read by the Exp upload; grey = calculated, ignored). Income / Expenses show Gross by R/P; R/P and Gross are what the upload reads.
  const ws3 = wb.addWorksheet("Exp Data");
  const eh = ["DocNo", "PayDate", "Head", "Mode", "Narration", "R/P", "Gross", "Income", "Expenses", "Emp", "BkgID", "Client", "Project"];
  const hdrRow = (ws: ExcelJS.Worksheet, cols: string[], typed: (c: string) => boolean) => {
    const r = ws.getRow(1);
    cols.forEach((c, i) => {
      const cell = r.getCell(i + 1);
      cell.value = c;
      cell.font = { bold: true };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: typed(c) ? FILL_COLOUR : CALC_COLOUR } };
    });
  };
  hdrRow(ws3, eh, (c) => EXP_FILL_COLS.has(c));
  const erows = inp.exps
    .filter((e) => String(e.ExpType ?? "") === "Expense" && sameCode(e.Director, dc))
    .filter((e) => { const d = isoToSerial(e.ValueDate as string); return d !== null && d >= ef && d <= et; })
    .sort((a, b) => String(a.PayDate ?? "").localeCompare(String(b.PayDate ?? "")) || String(a.DocNo ?? "").localeCompare(String(b.DocNo ?? "")));
  let inc = 0, outc = 0;
  for (const e of erows) {
    const g = num(e.Gross as number);
    const income = String(e["R/P"] ?? "") === "Receipt" ? g : 0, expense = String(e["R/P"] ?? "") === "Payment" ? g : 0;
    inc += income; outc += expense;
    const id = Number(e.id);
    const st = inp.storedExp?.get(id); // Emp and Project as typed on the entry, so an unchanged file uploads as no change
    const r = ws3.addRow([e.DocNo || (Number.isFinite(id) ? id : ""), asDate(e.PayDate), String(e.Head ?? ""), String(e.Mode ?? ""), String(e.Narration ?? ""), String(e["R/P"] ?? ""), g,
      income || null, expense || null, st ? st.emp ?? "" : String(e.Emp ?? ""), String(e.BkgID ?? ""), String(e.Client ?? ""), st ? st.project ?? "" : String(e.Project ?? "")]);
    r.getCell(2).numFmt = "dd-mm-yyyy"; [7, 8, 9].forEach((n) => (r.getCell(n).numFmt = NUM));
  }
  const t3 = ws3.addRow(["Total (Expense heads)", "", "", "", "", "", "", Math.round(inc), Math.round(outc)]);
  t3.font = { bold: true }; t3.eachCell((c) => (c.border = { top: { style: "thin" } })); t3.getCell(8).numFmt = NUM; t3.getCell(9).numFmt = NUM;
  [14, 12, 18, 12, 40, 10, 14, 14, 14, 24, 14, 26, 26].forEach((w, i) => (ws3.getColumn(i + 1).width = w));
  ws3.views = [{ state: "frozen", ySplit: 1 }];
  ws3.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: eh.length } };

  // ---- 4. Employee data with seat cost once charged (every Emp period under this Director). Same layout as the Emp sheet of the Bkg + Exp + Emp file:
  // a row is applied on upload only when its Action is filled (New / Change / Correct / Exit / Rejoin, picked from a drop-down); blank Action = reference row.
  const ws4 = wb.addWorksheet("Employee Data");
  const mh = ["Action", "Emp Code", "Name", "Effective From", "Exit Date", "Reportees Move To", "Emp", "ReportingHead", "Director", "Status", "Gender", "Branch", "Type", "RevShare", "ExpShare", "DOJ", "ChangeDateFrom", "ChangeDateTo", "Applicable", "ManMonths", ...(SEAT_CHARGED ? ["SeatCost"] : [])]; // SeatCost only once it is charged
  const calcEmp = new Set(["Director", "ChangeDateFrom", "ChangeDateTo", "ManMonths", "SeatCost"]);
  hdrRow(ws4, mh, (c) => !calcEmp.has(c));
  const today = new Date().toISOString().slice(0, 10);
  const mine = inp.emps.filter((r) => sameCode(r.calc.director, dc));
  let seat = 0, mm = 0;
  for (const r of mine) {
    seat += r.calc.seatCost; mm += r.calc.manMonths;
    const row = ws4.addRow([null, r.emp.split("~")[1] ?? "", null, null, null, null, r.emp, r.reportingHead, r.calc.director, r.status, r.gender, r.branch, r.type, r.revShare, r.expShare, asDate(r.doj ?? ""), asDate(r.changeDateFrom), asDate(r.changeDateTo ?? today), r.applicable, r.calc.manMonths, ...(SEAT_CHARGED ? [Math.round(r.calc.seatCost)] : [])]);
    [4, 5, 16, 17, 18].forEach((c) => (row.getCell(c).numFmt = "dd-mm-yyyy"));
    row.getCell(14).numFmt = "0.0%"; row.getCell(15).numFmt = "0.0%"; row.getCell(20).numFmt = "0.00"; row.getCell(21).numFmt = NUM;
  }
  const t4 = ws4.addRow(mh.map((_, i) => (i === 0 ? "Total (Employee Data)" : i === 19 ? Math.round(mm * 100) / 100 : i === 20 ? Math.round(seat) : "")));
  t4.font = { bold: true }; t4.eachCell((c) => (c.border = { top: { style: "thin" } })); t4.getCell(20).numFmt = "0.00"; t4.getCell(21).numFmt = NUM;
  mh.forEach((_, i) => (ws4.getColumn(i + 1).width = i === 6 || i === 7 || i === 8 || i === 2 || i === 5 ? 26 : 13));
  ws4.views = [{ state: "frozen", xSplit: 1, ySplit: 1 }];
  addEmpActionList(ws4, 1, mine.length + 1); // Action drop-down on the employee rows (not the Total row)
  ws4.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: mh.length } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
