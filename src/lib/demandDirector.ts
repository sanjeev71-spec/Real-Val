// Director-wise Demand: columns and rows shared by the screen and the Excel file (no Excel code here, so the page can use it).
import type { DemandRow } from "./calc/demand";

/** 1st demand incl. GST = what is still due on it + the cheques already received against it (cost missing: just the cheques). */
export const firstDemandGST = (r: DemandRow) => r.FirstNetDemandGST + r.ChqAmt;

export type DdKind = "text" | "date" | "num" | "int";
export const DD_COLS: { k: string; h: string; w: number; kind: DdKind; v: (r: DemandRow) => string | number | null; sum?: boolean }[] = [
  { k: "BkgID", h: "BkgID", w: 10, kind: "text", v: (r) => r.BkgID },
  { k: "Client", h: "Client", w: 36, kind: "text", v: (r) => r.Client },
  { k: "Project", h: "Project", w: 18, kind: "text", v: (r) => r.Project },
  { k: "BrokerName", h: "BrokerName", w: 22, kind: "text", v: (r) => r.BrokerName },
  { k: "BkgLoginDate", h: "BkgLoginDate", w: 13, kind: "date", v: (r) => r.BkgLoginDate },
  { k: "Area", h: "Area", w: 9, kind: "num", v: (r) => Math.round(r.Area), sum: true },
  { k: "Cost", h: "Cost + GST (Adjusted)", w: 15, kind: "num", v: (r) => Math.round(r.EffTCWithGST), sum: true },
  { k: "First", h: "1st Demand Amt (40%)", w: 15, kind: "num", v: (r) => Math.round(firstDemandGST(r)), sum: true },
  { k: "Chq", h: "ChqAmt Recd", w: 13, kind: "num", v: (r) => Math.round(r.ChqAmt), sum: true },
  { k: "Net", h: "1st Net Demand Including GST", w: 15, kind: "num", v: (r) => Math.round(r.FirstNetDemandGST), sum: true },
  { k: "Delay", h: "Delay Days (1st Demand)", w: 12, kind: "int", v: (r) => r.DelayDays },
];
/** Columns from here on are right-aligned (date and figures). */
export const DD_RIGHT_FROM = 4;
/** Column that carries the total label (Client). */
export const DD_LABEL_COL = 1;

export const DD_NOTE = "1st demand falls 45 days after the booking. 1st Demand Amt = 1st Net Demand Including GST + ChqAmt Recd. Cancelled and BBA Done bookings are not listed.";

const codeOf = (d: string) => (d.split("~")[1] ?? "").trim().toLowerCase();
export const nameOf = (d: string) => d.split("~")[0].trim();
const isBbaDone = (r: DemandRow) => r.BBAStatus.trim().toLowerCase() === "bba done";
const byDate = (a: DemandRow, b: DemandRow) => (a.BkgLoginDate ?? 0) - (b.BkgLoginDate ?? 0) || a.Client.localeCompare(b.Client);

export interface DdSection { live: DemandRow[]; notLive: DemandRow[] }
/** One Director's bookings (director as Name~Code, matched on the code): Live, then Not Live, by booking date; cancelled and BBA Done left out. */
export function directorDemand(director: string, rows: DemandRow[]): DdSection {
  const c = codeOf(director);
  const mine = rows.filter((r) => (c ? r.DirectorCode === c : r.Director === nameOf(director)) && r.status !== "cancelled" && !isBbaDone(r));
  const fs = (r: DemandRow) => r.FormStatus.trim().toLowerCase();
  return { live: mine.filter((r) => fs(r) === "live").sort(byDate), notLive: mine.filter((r) => fs(r) === "not live").sort(byDate) };
}

/** Totals of the summed columns. */
export const ddTotals = (list: DemandRow[]) => Object.fromEntries(DD_COLS.filter((c) => c.sum).map((c) => [c.k, list.reduce((s, r) => s + (c.v(r) as number), 0)])) as Record<string, number>;

/** Directors to offer (Name~Code, active flag): the P&L Directors plus any Director found only on a booking; for a sales user, only the Directors of their own bookings. */
export function demandDirectorList(info: { name: string; active: boolean }[], rows: DemandRow[], ownOnly: boolean) {
  const have = new Set(info.map((d) => codeOf(d.name)));
  const extra = new Map<string, { name: string; active: boolean }>();
  for (const r of rows) if (r.DirectorCode && !have.has(r.DirectorCode) && !extra.has(r.DirectorCode)) extra.set(r.DirectorCode, { name: `${r.Director}~${r.DirectorCode.toUpperCase()}`, active: true });
  const all = [...info, ...extra.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (!ownOnly) return all;
  const mine = new Set(rows.map((r) => r.DirectorCode));
  return all.filter((d) => mine.has(codeOf(d.name)));
}
