// Director-wise Demand: "how was this figure arrived at" for the click-for-detail popup (no server code here; the page builds the details).
import { FIRST_DEMAND_DAYS, GST_FACTOR, type DemandRow } from "./calc/demand";
import { COMPANY } from "./company";

/** Booking and Exp facts behind one booking's demand figures. */
export interface DdDetail {
  unit: string;
  builder: string;
  formStatus: string;
  bba: string;
  /** Rate build-up per sq ft: [label, value, sign]; sign -1 = deducted. */
  bsp: [string, number, 1 | -1][];
  charges: [string, number][];
  chargesTyped: boolean;
  netBsp: number;
  chargesPsf: number;
  tcPsf: number;
  tcAmt: number;
  /** Area x (FormRevisedPSF + AgreementRevisedPSF) and the SPD received; GST is on Total cost + revised - the higher of the two. */
  revisedAmt: number;
  spd: number;
  gstBase: number;
  gst: number;
  gstTyped: boolean;
  cheques: { date: string | null; no: string; bank: string; note: string; rp: string; amount: number }[];
}

const n = (x: unknown) => (typeof x === "number" ? x : Number(x) || 0);
const s = (x: unknown) => String(x ?? "").trim();
const eq = (a: unknown, b: string) => s(a).toLowerCase() === b.toLowerCase();

const BSP_PARTS: [string, string, 1 | -1][] = [
  ["BSPPSF", "BSP", 1], ["InaugralDiscountPSF", "Inaugural discount", -1], ["NPVDiscountPSF", "NPV discount", -1], ["SchemeDiscountPSF", "Scheme discount", -1],
  ["FormRevisedPSF", "Form revised", -1], ["AgreementRevisedPSF", "Agreement revised", -1], ["PaymentPlanDiscountPSF", "Payment plan discount", -1], ["OnFormDiscountPSF", "On-form discount", -1],
];
const CHARGE_PARTS: [string, string][] = [["PLCPSF", "PLC"], ["IFMSPSF", "IFMS"], ["PowerBackupPSF", "Power backup"], ["SinkingFundClubPSF", "Sinking fund / club"], ["OtherChargesPSF", "Other charges"]];

/** Details for the given bookings, from the computed Bkg rows and the Exp rows (cheques: Mode Chq, Head "Recd From Client"). */
export function buildDdDetails(bookings: Record<string, unknown>[], exps: Record<string, unknown>[], ids: Set<string>): Record<string, DdDetail> {
  const out: Record<string, DdDetail> = {};
  for (const b of bookings) {
    const id = s(b.BkgID);
    if (!ids.has(id.toUpperCase())) continue;
    const tcAmt = n(b.TotalCostAmt), gst = n(b.GST);
    const charges = CHARGE_PARTS.map(([k, l]): [string, number] => [l, n(b[k])]).filter(([, v]) => v !== 0);
    const chargesPsf = n(b.TotalChargesPSF);
    const revisedAmt = n(b.Area) * (n(b.FormRevisedPSF) + n(b.AgreementRevisedPSF)), spd = n(b.SPD);
    const gstBase = Math.max(0, tcAmt + revisedAmt - Math.max(revisedAmt, spd));
    out[id.toUpperCase()] = {
      unit: s(b.UnitNo), builder: s(b.Builder), formStatus: s(b.FormStatus), bba: s(b["BBA Status"]),
      bsp: BSP_PARTS.map(([k, l, sg]): [string, number, 1 | -1] => [l, n(b[k]), sg]).filter(([l, v]) => v !== 0 || l === "BSP"),
      charges, chargesTyped: Math.abs(charges.reduce((t, [, v]) => t + v, 0) - chargesPsf) > 0.005,
      netBsp: n(b.NetBSPPSF), chargesPsf, tcPsf: n(b.TotalCostPSF), tcAmt, revisedAmt, spd, gstBase, gst, gstTyped: Math.abs(gst - gstBase * COMPANY.gstRate) > 1,
      cheques: [],
    };
  }
  for (const e of exps) {
    const d = out[s(e.BkgID).toUpperCase()];
    if (!d || !eq(e.Mode, "Chq") || !eq(e.Head, "Recd From Client")) continue;
    const g = n(e.Gross);
    d.cheques.push({ date: (e.ValueDate as string) ?? null, no: s(e["Chq/UTR No"]), bank: s(e["Bank Name"]), note: s(e.Narration) || s(e.Remarks), rp: s(e["R/P"]), amount: eq(e["R/P"], "Receipt") ? g : eq(e["R/P"], "Payment") ? -g : 0 });
  }
  for (const d of Object.values(out)) d.cheques.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  return out;
}

/** A line of the popup: label, how it is worked out, value. kind "date" shows the value as a date (serial), "days" as a count, "psf" with 2 decimals. */
export interface ExLine { label: string; how?: string; value: number | string | null; kind?: "amt" | "psf" | "date" | "days" | "text"; strong?: boolean; gap?: boolean }
export interface Explain { title: string; intro?: string; lines: ExLine[]; cheques?: DdDetail["cheques"]; total?: { rows: { id: string; client: string; value: number }[]; sum: number } }

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Explanation of one figure of one booking. */
export function explainFigure(col: string, r: DemandRow, d: DdDetail | undefined, asOf: string): Explain {
  const A = r.Area, H = r.AgreementRevisedPSF, K = r.TotalCostAmt, L = r.GST, M = r.EffTotalCostAmt, O = r.ChqAmt;
  const Q = r.FirstDemandAmt, R = r.NetRecdExGST, S = r.FirstAROffset, T = r.FirstNetDemand;
  const head = `${r.BkgID} · ${r.Client}`;
  const costLines = (): ExLine[] => [
    ...(d ? [
      ...d.bsp.map(([l, v, sg]): ExLine => ({ label: `${sg < 0 ? "less " : ""}${l} (per sq ft)`, value: sg * v, kind: "psf" })),
      { label: "Net BSP (per sq ft)", how: "BSP less the discounts above", value: d.netBsp, kind: "psf", strong: true } as ExLine,
      ...d.charges.map(([l, v]): ExLine => ({ label: `add ${l} (per sq ft)`, value: v, kind: "psf" })),
      { label: "Total charges (per sq ft)", how: d.chargesTyped ? "typed on the booking (overrides the sum of the charges)" : "sum of the charges", value: d.chargesPsf, kind: "psf" } as ExLine,
    ] : []),
    { label: "Total cost (per sq ft)", how: "Net BSP + total charges (Bkg TotalCostPSF)", value: r.TotalCostPSF, kind: "psf", strong: true },
    { label: "Area (sq ft)", how: "Bkg Area", value: A, kind: "text" },
    { label: "Total cost", how: "Area × total cost per sq ft (Bkg TotalCostAmt)", value: K, strong: true, gap: true },
    { label: "add back Agreement revised", how: `Area × AgreementRevisedPSF = ${A} × ${H}`, value: H * A },
    { label: "Cost (Adjusted)", how: "Total cost + Agreement revised (cost before the Agreement revised deduction)", value: M, strong: true },
    ...(d && !d.gstTyped ? [
      { label: "Revised amount", how: `Area × (FormRevisedPSF + AgreementRevisedPSF)`, value: d.revisedAmt, gap: true } as ExLine,
      { label: "SPD received", how: "Bkg SPD", value: d.spd } as ExLine,
      { label: "GST base", how: "Total cost + revised amount − the higher of revised amount and SPD (price before revisions, less the higher of the two)", value: d.gstBase } as ExLine,
    ] : []),
    { label: "GST", how: d?.gstTyped ? "typed on the booking (Bkg GST)" : `${pct(COMPANY.gstRate)} of GST base (Bkg GST)`, value: L },
  ];
  const firstLines = (): ExLine[] => [
    { label: "Cost (Adjusted)", how: "see Cost + GST", value: M },
    { label: "1st demand (ex GST)", how: "40% of Cost (Adjusted)", value: Q, gap: true },
    { label: "less cheques received, ex GST", how: `ChqAmt ${Math.round(O).toLocaleString("en-IN")} ÷ ${GST_FACTOR}`, value: -R },
    { label: "less Agreement revised offset", how: `smaller of (40% − cheques ex GST) = ${Math.round(Q - R).toLocaleString("en-IN")} and the higher of Area × AgreementRevisedPSF = ${Math.round(H * A).toLocaleString("en-IN")} and SPD received (Bkg SPD) = ${Math.round(r.SPD).toLocaleString("en-IN")}`, value: -S },
    { label: "1st net demand (ex GST)", how: "what is left of the 1st demand", value: T, strong: true },
    { label: "1st Net Demand Including GST", how: `× ${GST_FACTOR}`, value: r.FirstNetDemandGST, strong: true },
  ];
  switch (col) {
    case "BkgLoginDate":
      return { title: `BkgLoginDate — ${head}`, lines: [
        { label: "BkgLoginDate", how: "Bkg BkgLoginDate (booking date)", value: r.BkgLoginDate, kind: "date", strong: true },
        { label: "1st demand due date", how: `booking date + ${FIRST_DEMAND_DAYS} days`, value: r.FirstDueDate, kind: "date" },
        ...(d ? [{ label: "Builder / Unit", value: `${d.builder} · ${d.unit}`, kind: "text" } as ExLine, { label: "FormStatus / BBA Status", value: `${d.formStatus} · ${d.bba || "-"}`, kind: "text" } as ExLine] : []),
      ] };
    case "Area":
      return { title: `Area — ${head}`, lines: [{ label: "Area (sq ft)", how: `Bkg Area of unit ${d?.unit || r.UnitNo || "-"}, ${r.Project}`, value: A, kind: "text", strong: true }] };
    case "Cost":
      return { title: `Cost + GST (Adjusted) — ${head}`, lines: [...costLines(), { label: "Cost + GST (Adjusted)", how: "Cost (Adjusted) + GST", value: r.EffTCWithGST, strong: true, gap: true }] };
    case "Chq":
      return { title: `ChqAmt Recd — ${head}`, intro: "Exp entries against this booking with Mode Chq and Head \"Recd From Client\" (Receipt adds, Payment deducts). Bkg ChqAmt is their total, rounded.", lines: [{ label: "ChqAmt Recd", value: O, strong: true }], cheques: d?.cheques ?? [] };
    case "Net":
      return { title: `1st Net Demand Including GST — ${head}`, lines: firstLines() };
    case "First":
      return { title: `1st Demand Amt (40%) — ${head}`, intro: "The 1st demand including GST, before the cheques received: what is still due on it plus the cheques already received.", lines: [
        ...firstLines(),
        { label: "add ChqAmt Recd", how: "cheques received against the booking", value: O, gap: true },
        { label: "1st Demand Amt (40%)", how: "1st Net Demand Including GST + ChqAmt Recd", value: r.FirstNetDemandGST + O, strong: true },
      ] };
    case "Delay":
      return { title: `Delay Days (1st Demand) — ${head}`, lines: [
        { label: "1st demand due date", how: `BkgLoginDate + ${FIRST_DEMAND_DAYS} days`, value: r.FirstDueDate, kind: "date" },
        { label: "As on", value: asOf, kind: "text" },
        { label: "1st Net Demand Including GST", value: r.FirstNetDemandGST },
        { label: "Delay Days", how: T > 0.005 ? "as-on date − due date (0 if not yet due)" : "0: nothing is left of the 1st demand", value: r.DelayDays, kind: "days", strong: true },
      ] };
    default:
      return { title: head, lines: [] };
  }
}

/** Explanation of a total: the bookings that make it up. */
export function explainTotal(colHead: string, sectionLabel: string, list: { id: string; client: string; value: number }[]): Explain {
  return { title: `${colHead} — ${sectionLabel}`, intro: `Sum of ${colHead} over the ${list.length} booking(s) listed in this section.`, lines: [], total: { rows: list, sum: list.reduce((t, x) => t + x.value, 0) } };
}
